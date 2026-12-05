"use client"

import { useEffect, useState } from "react"
import { useTranslations } from "next-intl"
import { ratingStats, type RatingRow } from "@/lib/ratings/model"
import { mxDay } from "@/lib/mx-time"

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n)

/** Números → Satisfacción (owner, 2026-12-05): installation ratings from the portal, the last 90 days and the latest comments. */
export function RatingsSection() {
  const t = useTranslations("numeros.ratings")
  const [data, setData] = useState<{ rows: RatingRow[]; since: string } | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    fetch("/api/interno/calificaciones", { cache: "no-store" })
      .then(async (r) => {
        if (!live) return
        if (!r.ok) return setError(true)
        // The 90 days are counted from when the list arrived.
        setData({ rows: ((await r.json()) as { ratings: RatingRow[] }).ratings, since: new Date(Date.now() - 90 * 86400000).toISOString() })
      })
      .catch(() => live && setError(true))
    return () => {
      live = false
    }
  }, [])
  const rows = data?.rows ?? null
  const s = data ? ratingStats(data.rows, data.since) : null
  return (
    <section aria-labelledby="rt-title" className="grid gap-2">
      <h2 id="rt-title" className="text-base font-medium text-foreground">
        {t("title")}
      </h2>
      <p className="text-xs text-zinc-400">{t("hint")}</p>
      {error ? (
        <p className="text-sm text-amber-200">{t("error")}</p>
      ) : !rows || !s ? (
        <p className="text-sm text-zinc-400">{t("loading")}</p>
      ) : (
        <>
          <p className="text-sm text-zinc-100">{s.avg === null ? t("none") : t("avg", { avg: s.avg.toLocaleString("es-MX", { maximumFractionDigits: 1 }), count: s.count })}</p>
          {s.count > 0 && <p className="font-mono text-xs text-zinc-400">{[5, 4, 3, 2, 1].map((n) => `${n}★ ${s.byStars[n - 1]}`).join(" · ")}</p>}
          {rows.length > 0 && (
            <ul className="grid gap-2">
              {rows.slice(0, 8).map((r) => (
                <li key={r.id} className={`grid gap-0.5 rounded-lg border p-2.5 text-sm ${r.stars <= 2 ? "border-red-400/40" : "border-white/10"}`}>
                  <span className="flex flex-wrap justify-between gap-2">
                    <a href={`/interno/admin/clientes?c=${r.clientId}`} className="text-zinc-100 underline decoration-white/20 underline-offset-4 hover:decoration-white">
                      {r.clientName || "—"}
                    </a>
                    <span className={r.stars <= 2 ? "text-red-300" : "text-amber-200"} aria-label={t("starsLabel", { n: r.stars })}>
                      {stars(r.stars)}
                    </span>
                  </span>
                  {r.comment && <span className="text-zinc-300">{r.comment}</span>}
                  <span className="font-mono text-xs text-zinc-400">{mxDay(r.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
