/**
 * An /empresas brief as a business opportunity (server side of app/api/oportunidades). lib/brief.ts is a client module,
 * so its needs are listed again here (a test keeps both lists equal).
 */
import { newOpportunity, type Opportunity, type OppNeed } from "./model"

export const WEB_NEEDS = ["internet", "fiberLan", "cabling", "wifi", "equipment"] as const

/** Internet alone → internet; network work alone → proyecto; both → ambos. Null when the body isn't a brief. */
export function briefOpportunity(v: unknown, now = new Date().toISOString()): Opportunity | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (!Array.isArray(o.needs) || !o.needs.length || o.needs.length > WEB_NEEDS.length) return null
  if (!o.needs.every((n) => (WEB_NEEDS as readonly unknown[]).includes(n))) return null
  if (typeof o.summary !== "string" || !o.summary.trim() || o.summary.length > 1500) return null
  if (o.company !== undefined && (typeof o.company !== "string" || o.company.length > 120)) return null
  const net = o.needs.some((n) => n !== "internet")
  const need: OppNeed = o.needs.includes("internet") ? (net ? "ambos" : "internet") : "proyecto"
  // Control characters out (it's shown on staff pages as text).
  const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim()
  return newOpportunity({ company: clean(String(o.company ?? "")).slice(0, 120), need, detail: clean(o.summary).slice(0, 1500), source: "web", by: "Sitio web", createdAt: now, updatedAt: now })
}
