import { NextResponse } from "next/server"
import { clientIp, ipHash } from "@/lib/reports/limits"
import { decodeRating } from "@/lib/ratings/model"
import { saveRating } from "@/lib/ratings/server"
import { clientForToken } from "@/lib/wispdavor/portal-server"

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" }

/** POST /api/mi-cuenta/calificacion {token, stars, comment}: the client rates their installation from the portal, once. */
export async function POST(request: Request) {
  const raw = await request.text()
  if (raw.length > 2048) return NextResponse.json({ error: "too_large" }, { status: 413, headers: HEADERS })
  let b: Record<string, unknown>
  try {
    b = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400, headers: HEADERS })
  }
  const rating = decodeRating(b)
  if (!rating) return NextResponse.json({ error: "bad_rating" }, { status: 400, headers: HEADERS })
  try {
    const found = await clientForToken(typeof b.token === "string" ? b.token.trim() : "", ipHash(clientIp(request.headers)), false)
    if (!found) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: HEADERS })
    if (found.kind === "limited") return NextResponse.json({ error: "too_many" }, { status: 429, headers: HEADERS })
    if (found.kind === "no-match") return NextResponse.json({ error: "no_match" }, { status: 404, headers: HEADERS })
    return NextResponse.json({ ok: true, outcome: await saveRating(found.client, rating.stars, rating.comment) }, { headers: HEADERS })
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: HEADERS })
  }
}
