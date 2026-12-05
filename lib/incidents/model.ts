/**
 * Incidentes (owner, 2026-12-05; design docs/superpowers/specs/2026-12-05-incidents-design.md): the outages Monitoreo
 * detects plus the ones the team records by hand, with their cause, what they hit and the credits given. Pure parts
 * (decoding what the page sends, who was affected, availability, credit amounts); the server is lib/incidents/server.ts.
 */
import { outageAmount, type Adjustment } from "../adjustments/model"
import type { Client } from "../clients/model"
import { liveOn } from "../interno/tablero2"
import { chargeFor } from "../payments/model"

export const CAUSES = ["fibra", "mantenimiento", "carrier", "energia", "equipo", "otro", "sin-falla"] as const
export type Cause = (typeof CAUSES)[number]
export const SCOPES = ["sitio", "torres", "clientes"] as const
export type Scope = (typeof SCOPES)[number]
/** Detected by a router (Monitoreo) or recorded by the team. */
export type IncidentKind = "sesiones" | "carrier" | "router" | "manual"

export type Incident = {
  id: string
  routerId: string
  siteId: string
  kind: IncidentKind
  startedAt: string
  /** "" = still open; a later time = planned to end then. */
  endedAt: string
  cause: Cause | ""
  note: string
  ticket: string
  scope: Scope
  towerIds: string[]
  clientIds: string[]
  detail: string
  createdBy: string
  updatedBy: string
  updatedAt: string
  creditedAt: string
  creditedBy: string
  creditedCount: number
}

/** What the page sends to record or change one (each field checked; unknown = left out). */
export type IncidentInput = Partial<Pick<Incident, "siteId" | "startedAt" | "endedAt" | "cause" | "note" | "ticket" | "scope" | "towerIds" | "clientIds">>

const ID = /^[\w-]{1,64}$/
const ids = (v: unknown, max: number) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && ID.test(x)))].slice(0, max) : undefined)
const time = (v: unknown) => {
  if (v === "") return ""
  if (typeof v !== "string" || v.length > 40) return undefined
  const t = Date.parse(v)
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined
}

/** The fields of a request body that are valid; null when something present is invalid. */
export function decodeInput(o: Record<string, unknown>): IncidentInput | null {
  const out: IncidentInput = {}
  if ("siteId" in o) {
    if (typeof o.siteId !== "string" || !ID.test(o.siteId)) return null
    out.siteId = o.siteId
  }
  for (const k of ["startedAt", "endedAt"] as const)
    if (k in o) {
      const t = time(o[k])
      if (t === undefined || (k === "startedAt" && !t)) return null
      out[k] = t
    }
  if ("cause" in o) {
    if (o.cause !== "" && !(CAUSES as readonly unknown[]).includes(o.cause)) return null
    out.cause = o.cause as Cause | ""
  }
  if ("scope" in o) {
    if (!(SCOPES as readonly unknown[]).includes(o.scope)) return null
    out.scope = o.scope as Scope
  }
  for (const [k, max] of [["note", 1000], ["ticket", 80]] as const)
    if (k in o) {
      if (typeof o[k] !== "string") return null
      out[k] = (o[k] as string).trim().slice(0, max)
    }
  for (const [k, max] of [["towerIds", 60], ["clientIds", 2000]] as const)
    if (k in o) {
      const l = ids(o[k], max)
      if (!l) return null
      out[k] = l
    }
  if (out.startedAt && out.endedAt && out.endedAt < out.startedAt) return null
  return out
}

/** Planned: recorded as maintenance and not started yet. */
export const planned = (i: Pick<Incident, "cause" | "startedAt">, nowIso: string) => i.cause === "mantenimiento" && i.startedAt > nowIso

/** Whether an incident hits a client (its deployment, narrowed by tower or by picked clients). */
export function hits(i: Pick<Incident, "siteId" | "scope" | "towerIds" | "clientIds">, c: Pick<Client, "id" | "siteId" | "towerId">): boolean {
  if (!i.siteId || c.siteId !== i.siteId) return i.scope === "clientes" && i.clientIds.includes(c.id)
  if (i.scope === "torres") return i.towerIds.includes(c.towerId)
  if (i.scope === "clientes") return i.clientIds.includes(c.id)
  return true
}

/** The clients it hit: in its reach, with a live service (internet or TV) on the day it started. */
export function affected(i: Incident, clients: Client[], startDay: string): Client[] {
  if (i.cause === "sin-falla") return []
  return clients.filter((c) => hits(i, c) && c.services.some((s) => liveOn(s, startDay)))
}

/** The adjustment note that ties a credit to its incident (one per client and incident). */
export const creditNote = (id: string) => `Incidente #${id}`
export const credited = (adjustments: Adjustment[], id: string) => new Set(adjustments.filter((a) => a.note === creditNote(id)).map((a) => a.clientId))

/** A client's credit: by days (its month ÷ 30 × days) or a fixed amount. */
export function creditFor(c: Client, month: string, by: { days: number } | { amount: number }): number {
  if ("amount" in by) return Math.round(by.amount * 100) / 100
  return outageAmount(chargeFor(c, month), by.days)
}

/** The adjustment for one client (kind falla, the incident's month, only that month). */
export function creditAdjustment(c: Client, month: string, amount: number, days: number | null, reason: string, incidentId: string, by: string): Omit<Adjustment, "id" | "createdAt" | "updatedAt"> {
  return { clientId: c.id, kind: "falla", amount, from: month, to: "", reason, note: creditNote(incidentId), days, by }
}

/** Hours an incident lasted inside [from, to) (open ones last until `to`). */
const clip = (i: Pick<Incident, "startedAt" | "endedAt">, from: number, to: number): [number, number] | null => {
  const a = Math.max(Date.parse(i.startedAt), from)
  const b = Math.min(i.endedAt ? Date.parse(i.endedAt) : to, to)
  return b > a ? [a, b] : null
}

/**
 * A deployment's availability over [from, to): 1 − the union of its whole-deployment incidents ÷ the window (false
 * alarms and planned windows not started yet left out), plus the hours of partial ones (towers or some clients).
 */
export function availability(list: Incident[], siteId: string, from: number, to: number): { ratio: number; downHours: number; partialHours: number; count: number } {
  const mine = list.filter((i) => i.siteId === siteId && i.cause !== "sin-falla")
  const spans = (scope: (s: Scope) => boolean) =>
    mine
      .filter((i) => scope(i.scope))
      .map((i) => clip(i, from, to))
      .filter((x): x is [number, number] => !!x)
      .sort((a, b) => a[0] - b[0])
  const union = (l: [number, number][]) => {
    let total = 0
    let cur: [number, number] | null = null
    for (const s of l) {
      if (cur && s[0] <= cur[1]) cur[1] = Math.max(cur[1], s[1])
      else {
        if (cur) total += cur[1] - cur[0]
        cur = [s[0], s[1]]
      }
    }
    return total + (cur ? cur[1] - cur[0] : 0)
  }
  const whole = spans((s) => s === "sitio")
  const down = union(whole)
  const partial = union(spans((s) => s !== "sitio"))
  const h = (ms: number) => Math.round((ms / 3600000) * 10) / 10
  return { ratio: to > from ? 1 - down / (to - from) : 1, downHours: h(down), partialHours: h(partial), count: mine.filter((i) => clip(i, from, to)).length }
}

/** Hours it has lasted (open: until now), shown next to it; the credit is the admin's call (owner: nothing suggested). */
export const hoursOf = (i: Pick<Incident, "startedAt" | "endedAt">, nowIso: string) => Math.max(0, Math.round(((Date.parse(i.endedAt && i.endedAt < nowIso ? i.endedAt : nowIso) - Date.parse(i.startedAt)) / 3600000) * 10) / 10)
