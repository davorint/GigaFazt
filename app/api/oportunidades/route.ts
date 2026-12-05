import { NextResponse } from "next/server"
import { getPool, hasDatabase } from "@/lib/db/client"
import { briefOpportunity } from "@/lib/pipeline/brief"
import { clientIp, hit, ipHash, underLimit } from "@/lib/reports/limits"
import { sync } from "@/lib/sync/server"

const MAX_BODY_BYTES = 4 * 1024
/** Briefs kept per sender address and from everyone together, per hour (like website requests). */
const PER_SENDER = 5
const GLOBAL = 100

/**
 * /empresas briefs (owner, 2026-12-05: "save them"): when the visitor opens WhatsApp with the summary, the brief is kept
 * as a new business opportunity (Ventas → Empresas, stage Nuevo, source "web"). Body { company, needs, summary }; no
 * personal data is asked. Answers ok even without a database (the WhatsApp message is what matters to the visitor).
 */
export async function POST(request: Request) {
  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 })
  let input: unknown
  try {
    input = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 })
  }
  const o = briefOpportunity(input)
  if (!o) return NextResponse.json({ error: "invalid_input" }, { status: 422 })
  if (!hasDatabase()) return NextResponse.json({ ok: true, kept: false })
  try {
    const pool = getPool()
    const mine = `op:${ipHash(clientIp(request.headers))}`
    if (!(await underLimit(pool, mine, PER_SENDER)) || !(await underLimit(pool, "op:all", GLOBAL))) return NextResponse.json({ error: "too_many" }, { status: 429 })
    await Promise.all([hit(pool, mine), hit(pool, "op:all")])
    const out = await sync("oportunidades", 0, [{ id: o.id, baseVersion: null, data: o, deleted: false, editedAt: o.createdAt }], "Sitio web")
    return NextResponse.json({ ok: true, kept: out.results[0]?.outcome === "saved" })
  } catch (e) {
    console.error("[oportunidad] not saved:", e instanceof Error ? e.message : e)
    return NextResponse.json({ ok: true, kept: false })
  }
}
