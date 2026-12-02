/**
 * Pruebas en equipo on the server: results (append-only table equipment_tests), the evidence the server already has for
 * "auto" checks, and the checks it runs against a router with its saved access. Server only.
 */
import { randomBytes } from "node:crypto"
import { getPool } from "@/lib/db/client"
import { r2On } from "@/lib/installs/r2"
import { queueBackup } from "@/lib/wispdavor/backups-server"
import { restViews, testRouter, liveView, withRouter, backupNow } from "@/lib/wispdavor/rest-server"
import { listRouters, queueAction } from "@/lib/wispdavor/routers-server"
import { isOnline } from "@/lib/wispdavor/routers"
import { checkById, type Role } from "./catalog"
import { MAX_NOTE, clampOutput, recent, roundTrip, type Verdict } from "./verdicts"

export type Result = { id: string; routerId: string | null; role: Role; checkId: string; verdict: Verdict; output: string; note: string; by: string; at: string }
export type Evidence = { ok: boolean | null; detail: string; at: string }

const toResult = (r: Record<string, unknown>): Result => ({
  id: String(r.id),
  routerId: (r.router_id as string | null) ?? null,
  role: r.role as Role,
  checkId: String(r.check_id),
  verdict: r.verdict as Verdict,
  output: String(r.output ?? ""),
  note: String(r.note ?? ""),
  by: String(r.created_by ?? ""),
  at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at ?? ""),
})

export async function saveResult(r: { routerId: string | null; role: Role; checkId: string; verdict: Verdict; output: string; note: string }, by: string): Promise<Result> {
  const row = (
    await getPool().query(`insert into equipment_tests (router_id, role, check_id, verdict, output, note, created_by) values ($1, $2, $3, $4, $5, $6, $7) returning *`, [
      r.routerId,
      r.role,
      r.checkId,
      r.verdict,
      clampOutput(r.output),
      r.note.slice(0, MAX_NOTE),
      by.slice(0, 60),
    ])
  ).rows[0] as Record<string, unknown>
  return toResult(row)
}

/** Every attempt for a device (newest first; the first per check is its current result). */
export async function resultsOf(routerId: string | null): Promise<Result[]> {
  const rows = routerId
    ? (await getPool().query(`select * from equipment_tests where router_id = $1 order by created_at desc limit 500`, [routerId])).rows
    : (await getPool().query(`select * from equipment_tests where router_id is null order by created_at desc limit 500`)).rows
  return (rows as Record<string, unknown>[]).map(toResult)
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : typeof v === "string" ? v : "")
const one = async (sql: string, args: unknown[]) => ((await getPool().query(sql, args)).rows[0] ?? {}) as Record<string, unknown>

/** What the server already knows for an "auto" check (ok null = nothing to judge yet). */
export async function evidence(routerId: string, checkId: string): Promise<Evidence> {
  const r = (await listRouters()).find((x) => x.id === routerId)
  if (!r) return { ok: null, detail: "router-not-found", at: "" }
  switch (checkId) {
    case "agent-report":
      return { ok: isOnline(r.lastSeenAt, r.pollScript), detail: r.lastSeenAt ? `last:${r.lastSeenAt}` : "never", at: r.lastSeenAt }
    case "agent-data": {
      const x = await one(`select count(*)::int users, count(*) filter (where active)::int active, max(seen_at) at from router_users where router_id = $1`, [routerId])
      const t = await one(`select count(*)::int n from traffic_5m where router_id = $1 and bucket > now() - interval '1 hour'`, [routerId])
      return { ok: Number(x.users) > 0 ? true : null, detail: `users:${x.users} active:${x.active} traffic:${t.n}`, at: iso(x.at) }
    }
    case "hardware": {
      const x = await one(`select bucket, cpu, temp, volt from router_hw where router_id = $1 order by bucket desc limit 1`, [routerId])
      return { ok: x.bucket ? recent(iso(x.bucket), 3 * r.pollScript + 5) : null, detail: x.bucket ? `cpu:${x.cpu} temp:${x.temp ?? "-"} volt:${x.volt ?? "-"}` : "none", at: iso(x.bucket) }
    }
    case "ifaces": {
      const x = await one(`select count(distinct name)::int n, max(bucket) at from router_if_5m where router_id = $1 and bucket > now() - interval '1 hour'`, [routerId])
      return { ok: Number(x.n) > 0 ? true : null, detail: `interfaces:${x.n}`, at: iso(x.at) }
    }
    case "backup": {
      const x = await one(`select count(*)::int n, max(created_at) at, max(checked_at) checked from router_backups where router_id = $1`, [routerId])
      return { ok: Number(x.n) > 0 ? true : null, detail: `copies:${x.n}`, at: iso(x.checked) > iso(x.at) ? iso(x.checked) : iso(x.at) }
    }
    case "action-roundtrip": {
      const rows = (await getPool().query(`select status, result, done_at from router_actions where router_id = $1 and "user" like 'wdtest-%' order by id desc limit 2`, [routerId])).rows as { status: string; result: string; done_at: Date | null }[]
      return { ok: roundTrip(rows.map((x) => x.status)), detail: rows.map((x) => `${x.status}${x.result ? `:${x.result}` : ""}`).join(" "), at: iso(rows[0]?.done_at) }
    }
    case "tunnel-handshake": {
      const x = await one(`select last_handshake, handshake_at from router_tunnels where router_id = $1`, [routerId])
      return { ok: x.handshake_at ? recent(iso(x.handshake_at), 3 * r.pollScript + 5) : null, detail: x.last_handshake ? `handshake:${x.last_handshake}` : "none", at: iso(x.handshake_at) }
    }
    case "video-r2":
      return { ok: r2On() ? true : null, detail: r2On() ? "configured" : "not-configured", at: "" }
    default:
      return { ok: null, detail: "not-auto", at: "" }
  }
}

/** Runs a "run" check against the router; the outcome is saved as a result and returned. */
export async function run(routerId: string, role: Role, checkId: string, by: string): Promise<Result> {
  const c = checkById(checkId)
  if (!c || c.how !== "run" || !c.roles.includes(role) || (role === "edificio" && c.write)) throw new Error("not-allowed")
  const needsAccess = ["rest-read", "rest-live", "rest-write-refused"].includes(checkId)
  if (needsAccess && !(await restViews())[routerId]) return saveResult({ routerId, role, checkId, verdict: "falla", output: "no-access", note: "" }, by)
  try {
    let output = ""
    switch (checkId) {
      case "rest-read":
        output = JSON.stringify(await testRouter(routerId))
        break
      case "rest-live": {
        const v = await liveView(routerId)
        output = JSON.stringify(v).slice(0, 4000)
        break
      }
      case "rest-write-refused": {
        const groups = await withRouter(routerId, false, async (call) => {
          const view = (await restViews())[routerId]
          const users = await call({ kind: "print", menu: "/user", where: { name: view.readUser } })
          const group = String((users[0] as Record<string, unknown> | undefined)?.group ?? "")
          return { group, rows: group ? await call({ kind: "print", menu: "/user/group", where: { name: group } }) : [] }
        })
        const policy = String((groups.rows[0] as Record<string, unknown> | undefined)?.policy ?? "")
        const canWrite = policy.split(",").some((p) => p.trim() === "write")
        return saveResult({ routerId, role, checkId, verdict: groups.group && !canWrite ? "pasa" : "falla", output: `group:${groups.group} policy:${policy}`, note: "" }, by)
      }
      case "backup":
        if ((await restViews())[routerId]) output = JSON.stringify(await backupNow(routerId, by)).slice(0, 2000)
        else {
          await queueBackup(routerId, by)
          output = "queued-for-agent"
        }
        break
      case "action-roundtrip": {
        const user = `wdtest-${randomBytes(2).toString("hex")}`
        await queueAction(routerId, { kind: "create", user, arg1: "default", arg2: randomBytes(6).toString("hex"), arg3: "", arg4: "" }, { by })
        await queueAction(routerId, { kind: "disable", user, arg1: "", arg2: "", arg3: "", arg4: "" }, { by })
        output = `queued:${user}`
        // Judged later by its evidence (the agent does it on its next visits).
        return saveResult({ routerId, role, checkId, verdict: "omitida", output, note: "en espera del agente" }, by)
      }
    }
    return saveResult({ routerId, role, checkId, verdict: "pasa", output, note: "" }, by)
  } catch (e) {
    return saveResult({ routerId, role, checkId, verdict: "falla", output: e instanceof Error ? e.message.slice(0, 2000) : "error", note: "" }, by)
  }
}
