/**
 * Instalaciones on the server: the readings table (append-only: this file only inserts and reads; a database trigger
 * refuses any UPDATE or DELETE, migration 0030), the limits setting, and the verdict computed from the deployment's
 * tree as stored when the reading arrives. Server code only.
 */
import "server-only"
import { getPool } from "../db/client"
import { expectedAt, type PointAt } from "../optical/tree"
import { decodeSite } from "../sites/model"
import { decodeLimits, readingStatus, type Limits, type Reading, type ReadingStatus } from "./reading"
import { decodeClient, withReading } from "../clients/model"
import { pointKey } from "../optical/tree"
import { sync } from "../sync/server"
import { assignedTo, decodeInstallation, jobPoints, type Installation } from "./model"

const KEY = "instalaciones"

export async function getLimits(): Promise<Limits> {
  const r = (await getPool().query(`select value from wisp_settings where key = $1`, [KEY])).rows[0] as { value: unknown } | undefined
  return decodeLimits(r?.value)
}

export async function setLimits(l: Limits, by: string): Promise<Limits> {
  const v = decodeLimits(l)
  await getPool().query(
    `insert into wisp_settings (key, value, updated_by) values ($1, $2, $3) on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
    [KEY, JSON.stringify(v), by]
  )
  return v
}

/** The light the deployment's tree (as stored now) expects at a point; null when the deployment or the path is unknown. */
export async function expectedNow(siteId: string, nodeId: string, output: number, at: PointAt): Promise<number | null> {
  const row = (await getPool().query(`select data from sites where id = $1 and deleted_at is null`, [siteId])).rows[0] as { data: unknown } | undefined
  const s = row ? decodeSite({ ...(row.data as object), id: siteId }) : null
  return s ? expectedAt(s, nodeId, output, at) : null
}

/** A correction names a reading of the same job and point (or none). */
export async function replacesOk(r: Pick<Reading, "replacesId" | "installationId" | "nodeId" | "output" | "at">): Promise<boolean> {
  if (!r.replacesId) return true
  const old = await readingById(r.replacesId)
  return !!old && old.installationId === r.installationId && old.nodeId === r.nodeId && old.output === r.output && old.at === r.at
}

/** A reading the server won't keep (answered 400 with its code). */
export class BadReading extends Error {}

export type NewReading = Omit<Reading, "expected" | "status" | "receivedAt"> & { memberId: string }

/** Keeps a reading once (the phone's id: a resend answers the stored one) with its verdict; never changes one. */
export async function addReading(r: NewReading): Promise<{ reading: Reading; duplicate: boolean }> {
  const pool = getPool()
  const had = await readingById(r.id)
  if (had) return { reading: had, duplicate: true }
  if (!(await replacesOk(r))) throw new BadReading("replaces")
  const expected = await expectedNow(r.siteId, r.nodeId, r.output, r.at)
  const status: ReadingStatus = readingStatus(r.dbm, expected, await getLimits())
  await pool.query(
    `insert into install_readings (id, installation_id, site_id, node_id, output, at, dbm, wavelength, expected, status, reason, replaces_id, photo_id, measured_at, lat, lng, member, member_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) on conflict (id) do nothing`,
    [r.id, r.installationId, r.siteId, r.nodeId, r.output, r.at, r.dbm, r.wavelength, expected, status, r.reason, r.replacesId, r.photoId, r.measuredAt, r.lat, r.lng, r.member, r.memberId]
  )
  const saved = await readingById(r.id)
  if (!saved) throw new Error("not-saved")
  return { reading: saved, duplicate: false }
}

type Row = {
  id: string
  installation_id: string
  site_id: string
  node_id: string
  output: number
  at: string
  dbm: number | null
  wavelength: number
  expected: number | null
  status: string
  reason: string
  replaces_id: string
  photo_id: string
  measured_at: Date
  received_at: Date
  lat: number | null
  lng: number | null
  member: string
}
const toReading = (x: Row): Reading => ({
  id: x.id,
  installationId: x.installation_id,
  siteId: x.site_id,
  nodeId: x.node_id,
  output: x.output,
  at: x.at === "extremo" ? "extremo" : "salida",
  dbm: x.dbm,
  wavelength: x.wavelength,
  expected: x.expected,
  status: x.status === "revisar" ? "revisar" : x.status === "omitido" ? "omitido" : "bien",
  reason: x.reason,
  replacesId: x.replaces_id,
  photoId: x.photo_id,
  measuredAt: x.measured_at.toISOString(),
  receivedAt: x.received_at.toISOString(),
  lat: x.lat,
  lng: x.lng,
  member: x.member,
})

export async function readingById(id: string): Promise<Reading | null> {
  const x = (await getPool().query<Row>(`select * from install_readings where id = $1`, [id])).rows[0]
  return x ? toReading(x) : null
}

/** An installation's readings, or a deployment's (newest last), at most 5000. */
export async function listReadings(by: { installationId?: string; siteId?: string }): Promise<Reading[]> {
  const [col, val] = by.installationId ? ["installation_id", by.installationId] : ["site_id", by.siteId ?? ""]
  const rows = (await getPool().query<Row>(`select * from install_readings where ${col} = $1 order by received_at limit 5000`, [val])).rows
  return rows.map(toReading)
}

/** Readings per element of a deployment (Despliegues: a measured element is retired, not removed). */
export async function readingCounts(siteId: string): Promise<Record<string, number>> {
  const rows = (await getPool().query<{ node_id: string; n: string }>(`select node_id, count(*) as n from install_readings where site_id = $1 group by node_id`, [siteId])).rows
  return Object.fromEntries(rows.map((r) => [r.node_id, Number(r.n)]))
}

/**
 * A new apartment's drop-end reading is the client's light: kept in Clientes too (its service's rxDbm and history).
 * Done here, not on the phone, since a técnico's phone doesn't have the clients (owner 2026-12-01). Saved like any
 * edit (a new version, synced to the phones) by "Instalaciones". true when the client's light was updated.
 */
export async function lightToClient(r: Reading): Promise<boolean> {
  if (r.dbm === null) return false
  const pool = getPool()
  const jobRow = (await pool.query(`select data from installations where id = $1 and deleted_at is null`, [r.installationId])).rows[0] as { data: unknown } | undefined
  const job = jobRow ? decodeInstallation({ ...(jobRow.data as object), id: r.installationId }) : null
  if (!job || job.type !== "departamento" || !job.clientId || !job.serviceId) return false
  const siteRow = (await pool.query(`select data from sites where id = $1 and deleted_at is null`, [job.siteId])).rows[0] as { data: unknown } | undefined
  const site = siteRow ? decodeSite({ ...(siteRow.data as object), id: job.siteId }) : null
  const last = site ? jobPoints(job, site).at(-1) : undefined
  if (!last || pointKey(last) !== pointKey(r)) return false
  const row = (await pool.query(`select version, data from clients where id = $1 and deleted_at is null`, [job.clientId])).rows[0] as { version: number; data: unknown } | undefined
  const c = row ? decodeClient({ ...(row.data as object), id: job.clientId }) : null
  if (!row || !c || !c.services.some((s) => s.id === job.serviceId)) return false
  const now = new Date().toISOString()
  const next = { ...c, services: c.services.map((s) => (s.id === job.serviceId ? withReading(s, r.dbm, s.oltRxDbm, r.measuredAt.slice(0, 10)) : s)), updatedAt: now }
  const out = await sync("clients", 0, [{ id: c.id, baseVersion: row.version, data: next, deleted: false, editedAt: now }], "Instalaciones")
  return out.results[0]?.outcome === "saved"
}

/** An installation as the database has it (null when missing or deleted). */
export async function jobById(id: string): Promise<Installation | null> {
  const row = (await getPool().query(`select data from installations where id = $1 and deleted_at is null`, [id])).rows[0] as { data: unknown } | undefined
  return row ? decodeInstallation({ ...(row.data as object), id }) : null
}

/** The jobs assigned to this name (a técnico's share, owner 2026-12-01). */
export async function jobsOf(name: string): Promise<Installation[]> {
  const rows = (await getPool().query(`select id, data from installations where deleted_at is null`)).rows as { id: string; data: unknown }[]
  return rows.map((r) => decodeInstallation({ ...(r.data as object), id: r.id })).filter((j): j is Installation => !!j && assignedTo(j, name))
}

/** Whether a stored field file is the meter photo of a reading of a job assigned to this name (what a técnico may see). */
export async function photoOfJobOf(fileId: string, name: string): Promise<boolean> {
  const f = (await getPool().query<{ ref_kind: string; ref_id: string }>(`select ref_kind, ref_id from field_files where id = $1`, [fileId])).rows[0]
  if (!f || f.ref_kind !== "lectura") return false
  const r = await readingById(f.ref_id)
  const job = r ? await jobById(r.installationId) : null
  return !!job && assignedTo(job, name)
}

