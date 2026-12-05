/**
 * Logins of a managed network (owner, 2026-12-05: "just the admins, readable on screen after pressing a show password
 * button"). Pure rules shared by the API and the tests; storage is lib/managed/secrets-server.ts. Outside the reveal
 * route only a SlotView ever leaves the server: which logins exist, never their values.
 */

export type SecretInput = { slotId: string; label: string; user: string; pass: string; extra: string; reason: string }

export type SlotView = { id: string; slotId: string; label: string; hasUser: boolean; createdAt: string; createdBy: string; reason: string; retired: boolean; replacesId: string }
export const SLOT_VIEW_KEYS = ["id", "slotId", "label", "hasUser", "createdAt", "createdBy", "reason", "retired", "replacesId"] as const

const ID = /^[\w-]{6,64}$/
const text = (v: unknown, min: number, max: number) => (typeof v === "string" && v.length >= min && v.length <= max ? v : null)

/** The login as typed, or "bad-input" (label 1–60, user ≤ 200, password 1–500, extra ≤ 2000, reason ≤ 300). */
export function checkSecret(v: unknown): SecretInput | "bad-input" {
  if (!v || typeof v !== "object") return "bad-input"
  const o = v as Record<string, unknown>
  const slotId = typeof o.slotId === "string" && ID.test(o.slotId) ? o.slotId : null
  const label = text(typeof o.label === "string" ? o.label.trim() : o.label, 1, 60)
  const user = text(o.user ?? "", 0, 200)
  const pass = text(o.pass, 1, 500)
  const extra = text(o.extra ?? "", 0, 2000)
  const reason = text(typeof o.reason === "string" ? o.reason.trim() : (o.reason ?? ""), 0, 300)
  if (slotId === null || label === null || user === null || pass === null || extra === null || reason === null) return "bad-input"
  return { slotId, label, user, pass, extra, reason }
}

export type SecretRow = { id: string; site_id: string; slot_id: string; label: string; user_sealed: string; pass_sealed: string; extra_sealed: string; replaces_id: string; reason: string; created_at: Date; created_by: string; retired_at: Date | null }

export const slotView = (r: SecretRow): SlotView => ({
  id: r.id,
  slotId: r.slot_id,
  label: r.label,
  hasUser: r.user_sealed !== "",
  createdAt: r.created_at.toISOString(),
  createdBy: r.created_by,
  reason: r.reason,
  retired: r.retired_at !== null,
  replacesId: r.replaces_id,
})

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789-_.!@#%"

/** A strong password for a device GigaFazt sets up (no 0/O/1/l/I to misread when typed on a device). */
export function generatePassword(len = 20, rand: (n: number) => number = cryptoRand): string {
  return Array.from({ length: len }, () => ALPHABET[rand(ALPHABET.length)]).join("")
}

function cryptoRand(n: number): number {
  // Rejection sampling: no bias toward the first characters.
  const limit = Math.floor(0x100000000 / n) * n
  const buf = new Uint32Array(1)
  for (;;) {
    globalThis.crypto.getRandomValues(buf)
    if (buf[0] < limit) return buf[0] % n
  }
}
