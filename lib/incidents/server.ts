/**
 * Incidentes on the server (table `outages`, extended 2026-12-05): the list for the page, recording and changing one,
 * marking it credited, and what a client's portal shows. Server only.
 */
import { getPool } from "@/lib/db/client"
import type { Client } from "@/lib/clients/model"
import { hits, planned, type Incident, type IncidentInput } from "./model"

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : typeof v === "string" ? v : "")
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [])

const toIncident = (r: Record<string, unknown>): Incident => ({
  id: String(r.id),
  routerId: String(r.router_id ?? ""),
  siteId: String(r.site_id ?? ""),
  kind: String(r.kind) as Incident["kind"],
  startedAt: iso(r.started_at),
  endedAt: iso(r.ended_at),
  cause: String(r.cause ?? "") as Incident["cause"],
  note: String(r.note ?? ""),
  ticket: String(r.ticket ?? ""),
  scope: (String(r.scope ?? "sitio") as Incident["scope"]) || "sitio",
  towerIds: list(r.tower_ids),
  clientIds: list(r.client_ids),
  detail: String(r.detail ?? ""),
  createdBy: String(r.created_by ?? ""),
  updatedBy: String(r.updated_by ?? ""),
  updatedAt: iso(r.updated_at),
  creditedAt: iso(r.credited_at),
  creditedBy: String(r.credited_by ?? ""),
  creditedCount: Number(r.credited_count ?? 0),
})

/** Every incident open, planned or started in the last 400 days (a year of availability plus room), newest first. */
export async function listIncidents(): Promise<Incident[]> {
  const rows = (await getPool().query(`select * from outages where ended_at is null or ended_at > now() or started_at > now() - interval '400 days' order by started_at desc limit 2000`)).rows
  return (rows as Record<string, unknown>[]).map(toIncident)
}

export async function getIncident(id: string): Promise<Incident | null> {
  if (!/^\d{1,18}$/.test(id)) return null
  const r = (await getPool().query(`select * from outages where id = $1`, [id])).rows[0] as Record<string, unknown> | undefined
  return r ? toIncident(r) : null
}

/** A recorded one (kind "manual", no router): needs a deployment and a start. */
export async function createIncident(p: IncidentInput, by: string): Promise<Incident> {
  if (!p.siteId || !p.startedAt) throw new Error("bad-input")
  const r = (
    await getPool().query(
      `insert into outages (router_id, site_id, kind, started_at, ended_at, cause, note, ticket, scope, tower_ids, client_ids, created_by, updated_by, updated_at)
       values ('', $1, 'manual', $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $10, now()) returning *`,
      [p.siteId, p.startedAt, p.endedAt || null, p.cause ?? "", p.note ?? "", p.ticket ?? "", p.scope ?? "sitio", JSON.stringify(p.towerIds ?? []), JSON.stringify(p.clientIds ?? []), by.slice(0, 60)]
    )
  ).rows[0] as Record<string, unknown>
  return toIncident(r)
}

/**
 * Changes one. A detected one keeps the routers' deployment, start and end (what was measured); the rest can be set.
 * Null = not found; "detected" = a field only recorded ones take.
 */
export async function updateIncident(id: string, p: IncidentInput, by: string): Promise<Incident | null | "detected"> {
  const cur = await getIncident(id)
  if (!cur) return null
  if (cur.kind !== "manual" && (p.siteId !== undefined || p.startedAt !== undefined || p.endedAt !== undefined)) return "detected"
  const n = { ...cur, ...p }
  if (n.endedAt && n.endedAt < n.startedAt) throw new Error("bad-input")
  const r = (
    await getPool().query(
      `update outages set site_id = $2, started_at = $3, ended_at = $4, cause = $5, note = $6, ticket = $7, scope = $8, tower_ids = $9::jsonb, client_ids = $10::jsonb, updated_by = $11, updated_at = now()
        where id = $1 returning *`,
      [id, n.siteId, n.startedAt, n.endedAt || null, n.cause, n.note, n.ticket, n.scope, JSON.stringify(n.towerIds), JSON.stringify(n.clientIds), by.slice(0, 60)]
    )
  ).rows[0] as Record<string, unknown>
  return toIncident(r)
}

/** Removes a recorded one that was never credited (a mistake); detected ones stay (they're what the routers saw). */
export async function removeIncident(id: string): Promise<"ok" | "not-found" | "detected" | "credited"> {
  const cur = await getIncident(id)
  if (!cur) return "not-found"
  if (cur.kind !== "manual") return "detected"
  if (cur.creditedCount > 0) return "credited"
  await getPool().query(`delete from outages where id = $1 and kind = 'manual' and credited_count = 0`, [id])
  return "ok"
}

/** Adds the credits just made (Ajustes, saved by the admin's phone) to its count. */
export async function markCredited(id: string, count: number, by: string): Promise<Incident | null> {
  const r = (await getPool().query(`update outages set credited_at = now(), credited_by = $2, credited_count = credited_count + $3 where id = $1 returning *`, [id, by.slice(0, 60), count])).rows[0] as
    | Record<string, unknown>
    | undefined
  return r ? toIncident(r) : null
}

/**
 * What a client's portal shows: an incident open now that reaches them (not a false alarm), else a planned maintenance
 * that reaches them from 3 days before its start until it ends. Null = nothing.
 */
export type PortalIncident = { since: string; until: string; maintenance: boolean; upcoming: boolean }
export async function clientIncident(c: Pick<Client, "id" | "siteId" | "towerId">): Promise<PortalIncident | null> {
  const rows = (
    await getPool().query(
      `select *, started_at <= now() as begun from outages
        where (site_id = $1 or client_ids ? $2) and cause <> 'sin-falla'
          and started_at < now() + interval '3 days' and (ended_at is null or ended_at > now())
        order by started_at limit 20`,
      [c.siteId || "-", c.id]
    )
  ).rows as Record<string, unknown>[]
  // "Started" by the database's clock (the one that stamped a detected outage; the app's may be a moment behind).
  const begun = new Set(rows.filter((r) => r.begun === true).map((r) => String(r.id)))
  const now = new Date().toISOString()
  const mine = rows.map(toIncident).filter((i) => hits(i, c))
  const open = mine.find((i) => begun.has(i.id))
  if (open) return { since: open.startedAt, until: open.endedAt, maintenance: open.cause === "mantenimiento", upcoming: false }
  const next = mine.find((i) => !begun.has(i.id) && planned(i, now))
  return next ? { since: next.startedAt, until: next.endedAt, maintenance: true, upcoming: true } : null
}
