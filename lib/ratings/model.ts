/**
 * Satisfaction ratings (owner, 2026-12-05: asked after the installation; 1–5 stars + comment; 1 or 2 stars alerts the
 * team). The portal asks once per client while their newest service started within RATING_WINDOW_DAYS (so a client of
 * years isn't asked about an installation long past). Stored server-side (table `ratings`), one per client and kind.
 */
import type { Client } from "../clients/model"

export const RATING_WINDOW_DAYS = 90
export const LOW_STARS = 2
export const MAX_COMMENT = 500

/** The newest start of a live service on or before today ("" = none yet). */
export function installedOn(c: Client, today: string): string {
  return c.services.filter((s) => s.status !== "cancelado" && s.start && s.start <= today).reduce((a, s) => (s.start > a ? s.start : a), "")
}

const days = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000)

/** Whether the portal asks this client to rate their installation. */
export const asksRating = (c: Client, today: string, rated: boolean) => {
  const start = installedOn(c, today)
  return !rated && !!start && days(start, today) <= RATING_WINDOW_DAYS
}

/** What the portal sends, checked: 1–5 whole stars and a comment (trimmed, control characters out). */
export function decodeRating(v: unknown): { stars: number; comment: string } | null {
  if (typeof v !== "object" || v === null) return null
  const o = v as Record<string, unknown>
  if (typeof o.stars !== "number" || !Number.isInteger(o.stars) || o.stars < 1 || o.stars > 5) return null
  if (o.comment !== undefined && typeof o.comment !== "string") return null
  const comment = String(o.comment ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, MAX_COMMENT)
  return { stars: o.stars, comment }
}

export type RatingRow = { id: string; clientId: string; clientName: string; stars: number; comment: string; createdAt: string }

/** Average and count of the ratings since `from` (ISO), and how many of each star. */
export function ratingStats(rows: RatingRow[], from: string): { avg: number | null; count: number; byStars: number[] } {
  const mine = rows.filter((r) => r.createdAt >= from)
  const byStars = [1, 2, 3, 4, 5].map((s) => mine.filter((r) => r.stars === s).length)
  return { avg: mine.length ? mine.reduce((a, r) => a + r.stars, 0) / mine.length : null, count: mine.length, byStars }
}
