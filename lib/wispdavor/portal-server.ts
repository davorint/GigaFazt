/**
 * The client portal (WispDavor → Portal, owner 2026-11-21: "Private link"; shows balance and what's due, payment
 * history, services and plan, and fault reports). Staff create a link per client in /interno; the client opens
 * /mi-cuenta#<token> and the page asks /api/mi-cuenta with the token. Only that client's data goes back: first name,
 * building/apartment, services (type, plan, monthly price, status), the Cobranza ledger, payments (date, amount, method)
 * and their reports of the last 90 days (code, problem, status, dates). Never notes, other people or staff names.
 *
 * Limits: 60 portal reads per hour per sender address, and wrong tokens count in the same bucket. Server code only.
 */
import "server-only"
import { randomBytes } from "node:crypto"
import { clientLabel, decodeClient, type Client } from "../clients/model"
import { getPool, hasDatabase } from "../db/client"
import { todayInMexico } from "../lead"
import { decodePayment, ledger, payBy, type Payment, type PayStatus } from "../payments/model"
import { hit, underLimit } from "../reports/limits"
import { reportCode, type ReportCategory, type ReportStatus } from "../reports/model"
import { newId } from "../survey/id"
import { amountToCharge, type PayKind } from "./online"
import { clientIncident, type PortalIncident } from "@/lib/incidents/server"
import { asksRating } from "@/lib/ratings/model"
import { hasRated } from "@/lib/ratings/server"
import { signed, type AdjKind, type Adjustment } from "@/lib/adjustments/model"
import { loadAdjustments } from "@/lib/adjustments/server"

export const PORTAL_READS_PER_HOUR = 60
/** 24 random bytes as base64url: 32 characters. */
export const newToken = () => randomBytes(24).toString("base64url")
export const TOKEN = /^[A-Za-z0-9_-]{32}$/

export type PortalLink = { id: string; clientId: string; token: string; createdAt: string; createdBy: string; revokedAt: string; lastSeenAt: string; seenCount: number }

const row = (r: Record<string, unknown>): PortalLink => ({
  id: String(r.id),
  clientId: String(r.client_id),
  token: String(r.token),
  createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : "",
  createdBy: String(r.created_by ?? ""),
  revokedAt: r.revoked_at instanceof Date ? r.revoked_at.toISOString() : "",
  lastSeenAt: r.last_seen_at instanceof Date ? r.last_seen_at.toISOString() : "",
  seenCount: Number(r.seen_count ?? 0),
})

export async function listLinks(): Promise<PortalLink[]> {
  return ((await getPool().query(`select * from portal_links order by created_at desc limit 5000`)).rows as Record<string, unknown>[]).map(row)
}

/** A new link for a client; the client's earlier links stay valid until revoked (the staff page revokes them first). */
export async function createLink(clientId: string, by: string): Promise<PortalLink> {
  const r = await getPool().query(`insert into portal_links (id, client_id, token, created_by) values ($1, $2, $3, $4) returning *`, [newId(), clientId, newToken(), by])
  return row(r.rows[0] as Record<string, unknown>)
}

export async function revokeLinks(clientId: string): Promise<number> {
  const r = await getPool().query(`update portal_links set revoked_at = now() where client_id = $1 and revoked_at is null`, [clientId])
  return r.rowCount ?? 0
}

export type PortalView = {
  firstName: string
  place: string
  services: { type: string; plan: string; monthly: number | null; status: string }[]
  balance: { status: PayStatus; monthly: number; owed: number; lateMonths: string[]; coveredUntil: string; nextDue: string; payBy: string; nextCharge: number }
  payments: { date: string; amount: number; method: string; reference: string }[]
  /** Ajustes of the last 12 months, newest first, with the reason the client sees (never the internal note). */
  adjustments: { month: string; kind: AdjKind; reason: string; amount: number }[]
  reports: { code: string; category: ReportCategory; status: ReportStatus; createdAt: string; resolvedAt: string }[]
  today: string
  /** Online payment (phase 2), null when Stripe isn't set up on the host. */
  online: { amount: number; methods: PayKind[]; autopay: { active: boolean; brand: string; last4: string } } | null
  /** An outage open that reaches the client (phase 4; Incidentes: by tower or client too), or a maintenance planned within 3 days: a banner. */
  outage: PortalIncident | null
  /** Asks the client to rate their installation (once, within 90 days of it; lib/ratings). */
  askRating: boolean
}
export type PortalLookup = { kind: "ok"; view: PortalView } | { kind: "no-match" } | { kind: "limited" } | null
export type TokenLookup = { kind: "ok"; client: Client; payments: Payment[] } | { kind: "no-match" } | { kind: "limited" } | null

/** The client a portal token belongs to, with their payments (rate-limited per sender; null without a database). */
export async function clientForToken(token: string, sender: string, count = true): Promise<TokenLookup> {
  if (!hasDatabase()) return null
  const pool = getPool()
  if (!(await underLimit(pool, `p:${sender}`, PORTAL_READS_PER_HOUR))) return { kind: "limited" }
  await hit(pool, `p:${sender}`)
  if (!TOKEN.test(token)) return { kind: "no-match" }
  const link = (
    await pool.query(
      count
        ? `update portal_links set last_seen_at = now(), seen_count = seen_count + 1 where token = $1 and revoked_at is null returning client_id`
        : `select client_id from portal_links where token = $1 and revoked_at is null`,
      [token]
    )
  ).rows[0] as { client_id: string } | undefined
  if (!link) return { kind: "no-match" }
  const found = (await pool.query(`select id, data from clients where id = $1 and deleted_at is null`, [link.client_id])).rows[0] as { id: string; data: unknown } | undefined
  const client = found ? decodeClient(found.data) : null
  if (!found || !client) return { kind: "no-match" }
  client.id = found.id
  const payments = ((await pool.query(`select data from payments where deleted_at is null and client_id = $1`, [client.id])).rows as { data: unknown }[])
    .map((r) => decodePayment(r.data))
    .filter((p): p is Payment => p !== null)
    .map((p) => ({ ...p, clientId: client.id }))
  return { kind: "ok", client, payments }
}

/** The portal of the client a token belongs to (null without a database). */
export async function portalView(token: string, sender: string, online: (c: Client, amount: number) => Promise<PortalView["online"]> = async () => null): Promise<PortalLookup> {
  const found = await clientForToken(token, sender)
  if (!found || found.kind !== "ok") return found
  const { client, payments } = found
  const pool = getPool()
  const reports = (
    (await pool.query(`select id, data from reports where deleted_at is null and client_id = $1 and created_at > now() - interval '90 days' order by created_at desc limit 10`, [client.id])).rows as {
      id: string
      data: Record<string, unknown>
    }[]
  ).map(({ id, data }) => ({
    code: reportCode({ id }),
    category: String(data.category ?? "otro") as ReportCategory,
    status: String(data.status ?? "nuevo") as ReportStatus,
    createdAt: String(data.createdAt ?? ""),
    resolvedAt: String(data.resolvedAt ?? ""),
  }))
  const today = todayInMexico()
  const v = view(client, payments, reports, today, await loadAdjustments([client.id]))
  return { kind: "ok", view: { ...v, online: await online(client, amountToCharge(v.balance)), outage: await clientIncident(client).catch(() => null), askRating: asksRating(client, today, await hasRated(client.id).catch(() => true)) } }
}

/** What the portal shows of a client (pure, for tests). */
export function view(client: Client, payments: Payment[], reports: PortalView["reports"], today: string, adj: Adjustment[] = []): PortalView {
  const l = ledger(client, payments, today, adj)
  return {
    firstName: client.name.trim().split(/\s+/)[0] ?? "",
    place: [client.building, client.tower, client.apartment].filter(Boolean).join(" · ") || clientLabel(client),
    services: client.services.filter((s) => s.status !== "cancelado").map((s) => ({ type: s.type, plan: s.plan, monthly: s.monthly, status: s.status })),
    balance: { status: l.status, monthly: l.monthly, owed: Math.round(l.owed * 100) / 100, lateMonths: l.lateMonths, coveredUntil: l.coveredUntil, nextDue: l.nextDue, payBy: payBy(l.nextDue), nextCharge: l.nextCharge },
    payments: payments
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 24)
      .map((p) => ({ date: p.date, amount: p.amount, method: p.method, reference: p.reference })),
    adjustments: l.months
      .slice(-12)
      .reverse()
      .flatMap((m) => m.adjustments.map((a) => ({ month: m.month, kind: a.kind, reason: a.reason, amount: signed(a) }))),
    reports,
    today,
    online: null,
    outage: null,
    askRating: false,
  }
}
