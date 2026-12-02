import type { NextRequest } from "next/server"
import { hasDatabase } from "@/lib/db/client"
import { accessOf, editorOf, json, requireInterno, whoIs } from "@/lib/internal-api"
import { kindAllowed, kindWritable, type Access } from "@/lib/team/roles"
import { getPool } from "@/lib/db/client"
import { assignedTo, decodeInstallation, keepAssignment, type Installation } from "@/lib/installs/model"
import { decodeSite, keepSiteButFieldNodes, networkView, type Site } from "@/lib/sites/model"
import type { Policy } from "@/lib/sync/server"

/**
 * A técnico (owner 2026-12-01: "his job is only to install what is previously assigned by the admins… only the
 * instalaciones tab"): of an installation assigned to them only its progress changes (keepAssignment); of a deployment
 * only elements built in the field are added (keepSiteButFieldNodes); nothing is created or deleted. Others: no policy.
 */
function policyOf(a: Access, kind: SyncKind, name: string): Policy | undefined {
  if (a.admin || a.role !== "tecnico") return undefined
  if (kind === "instalaciones")
    return {
      refuseDelete: true,
      refuseCreate: true,
      allow: (current) => !!current && assignedTo(decodeInstallation(current) ?? { installers: [] }, name),
      shape: (data, current) => keepAssignment(data as Installation, decodeInstallation(current) as Installation),
    }
  if (kind === "sites") return { refuseDelete: true, refuseCreate: true, shape: (data, current) => keepSiteButFieldNodes(data as Site, decodeSite(current) as Site) }
  return undefined
}

/**
 * What a técnico's phone receives: only the installations assigned to them and, of the deployments, only those of
 * their jobs and only their network (networkView). The rest comes as removed, so a job taken from them leaves the phone.
 */
async function forTecnico(kind: SyncKind, records: SyncResponse["records"], name: string): Promise<SyncResponse["records"]> {
  const gone = (r: SyncResponse["records"][number]) => ({ ...r, data: null, deleted: true })
  if (kind === "instalaciones") return records.map((r) => (r.deleted || assignedTo(decodeInstallation(r.data) ?? { installers: [] }, name) ? r : gone(r)))
  if (kind !== "sites") return records
  const jobs = ((await getPool().query(`select data from installations where deleted_at is null`)).rows as { data: unknown }[]).map((x) => decodeInstallation(x.data)).filter((j): j is Installation => !!j && assignedTo(j, name))
  const mine = new Set(jobs.map((j) => j.siteId))
  return records.map((r) => {
    if (r.deleted || !mine.has(r.id)) return r.deleted ? r : gone(r)
    const site = decodeSite({ ...(r.data as object), id: r.id })
    return site ? { ...r, data: networkView(site) } : gone(r)
  })
}
import { MAX_BODY_BYTES, MAX_CHANGES, SYNC_KINDS, type Change, type SyncKind, type SyncResponse } from "@/lib/sync/protocol"
import { sync } from "@/lib/sync/server"

/**
 * POST /api/interno/sync: a phone's changes to one kind of record (surveys, materials or providers) in, everything
 * changed since its last sync out (lib/sync/protocol.ts). Signed in only; the editor's name comes from the
 * `x-interno-nombre` header.
 */
export async function POST(request: NextRequest) {
  const denied = await requireInterno(request)
  if (denied) return denied
  if (!hasDatabase()) return json({ error: "no-database" }, 503)
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return json({ error: "too-large" }, 413)
  let body: unknown
  try {
    const text = await request.text()
    if (text.length > MAX_BODY_BYTES) return json({ error: "too-large" }, 413)
    body = JSON.parse(text)
  } catch {
    return json({ error: "bad-json" }, 400)
  }
  const b = body as { kind?: unknown; since?: unknown; changes?: unknown }
  if (!SYNC_KINDS.includes(b.kind as SyncKind)) return json({ error: "bad-kind" }, 400)
  // Phase 14: a role only syncs its kinds of records (the phone skips the others quietly).
  const access = await accessOf(request)
  if (access && !kindAllowed(access, b.kind as SyncKind)) return json({ error: "forbidden-kind" }, 403)
  // A técnico's name (their account's): what they receive and may change follows the jobs assigned to it.
  const tech = access && !access.admin && access.role === "tecnico" ? ((await whoIs(request))?.member?.name ?? "") : null
  const since = typeof b.since === "number" && Number.isFinite(b.since) && b.since >= 0 ? Math.floor(b.since) : 0
  if (!Array.isArray(b.changes) || b.changes.length > MAX_CHANGES) return json({ error: "bad-changes" }, 400)
  const changes: Change[] = []
  for (const x of b.changes as Record<string, unknown>[]) {
    if (!x || typeof x !== "object" || typeof x.id !== "string" || typeof x.editedAt !== "string") return json({ error: "bad-change" }, 400)
    changes.push({
      id: x.id,
      baseVersion: typeof x.baseVersion === "number" && Number.isInteger(x.baseVersion) ? x.baseVersion : null,
      data: x.data ?? null,
      deleted: x.deleted === true,
      editedAt: x.editedAt,
    })
  }
  // A kind this role only reads: its changes are refused one by one (the phone shows them), the records still come.
  if (access && changes.length && !kindWritable(access, b.kind as SyncKind)) {
    try {
      const r = await sync(b.kind as SyncKind, since, [], await editorOf(request))
      return json({ ...r, records: tech ? await forTecnico(r.kind, r.records, tech) : r.records, results: changes.map((c) => ({ id: c.id, outcome: "rejected" as const, reason: "solo-lectura" })) })
    } catch (e) {
      return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
    }
  }
  try {
    const r = await sync(b.kind as SyncKind, since, changes, await editorOf(request), access && tech !== null ? policyOf(access, b.kind as SyncKind, tech) : undefined)
    return json(tech ? { ...r, records: await forTecnico(r.kind, r.records, tech) } : r)
  } catch (e) {
    return json({ error: "server", detail: e instanceof Error ? e.message.slice(0, 160) : "error" }, 500)
  }
}
