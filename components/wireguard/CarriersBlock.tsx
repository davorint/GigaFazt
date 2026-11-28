"use client"

import { useTranslations } from "next-intl"
import { LineChart, SERIES_COLORS } from "@/components/wispdavor/LineChart"
import { bps } from "@/lib/wispdavor/rest"
import type { Range } from "@/lib/wispdavor/hardware"
import type { WgView } from "@/lib/wispdavor/hardware-server"
import { bytes, when } from "./format"
import { SeriesTable } from "./SeriesTable"

/** Traffic per carrier interface (and the tunnel's): rate over the range, the busiest 5 minutes, % of the link's speed. */
export function CarriersBlock({ view, range }: { view: WgView; range: Range }) {
  const t = useTranslations("wireguard")
  const hourly = range === "30d" || range === "6m"
  return (
    <section aria-labelledby="wg-carriers" className="surface grid gap-4 rounded-2xl p-5">
      <div>
        <h2 id="wg-carriers" className="text-lg font-medium text-foreground">
          {t("carriers.title")}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-zinc-300">{t("carriers.lead")}</p>
      </div>
      {!view.ifaces.length && <p className="text-sm text-zinc-300">{t("carriers.none")}</p>}
      {view.ifaces.map((i) => {
        const s = i.series
        const secs = hourly ? 3600 : 300
        const down = s.reduce((a, p) => a + (p.rxBps * secs) / 8, 0)
        const up = s.reduce((a, p) => a + (p.txBps * secs) / 8, 0)
        const peakDown = Math.max(0, ...s.map((p) => p.rxPeakBps))
        const use = i.downMbps ? Math.round((peakDown / (i.downMbps * 1e6)) * 100) : null
        return (
          <article key={i.name} className="grid gap-3 rounded-xl border border-white/10 p-4">
            <header className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-mono text-base text-foreground">
                {i.name}
                {i.carrier && <span className="ml-2 font-sans text-sm text-zinc-300">{i.carrier}</span>}
                {i.tunnel && <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 font-sans text-xs text-zinc-200">{t("carriers.tunnel")}</span>}
              </h3>
              <span className={`font-mono text-xs ${i.running ? "text-emerald-400" : "text-red-400"}`}>● {i.running ? t("carriers.running") : t("carriers.stopped")}</span>
            </header>
            <p className="text-sm text-zinc-300">
              {t("carriers.total", { down: bytes(down), up: bytes(up) })} {t("carriers.peakLine", { v: bps(peakDown) })}
              {use !== null && i.downMbps ? ` · ${t("carriers.use", { pct: use, speed: i.downMbps })}` : ""}
            </p>
            {!i.tunnel && !i.downMbps && <p className="text-xs text-zinc-400">{t("carriers.noSpeed")}</p>}
            {s.length > 1 && (
              <LineChart
                times={s.map((p) => p.t)}
                series={[
                  { label: t("carriers.down"), color: SERIES_COLORS[0], values: s.map((p) => p.rxBps / 1e6) },
                  { label: t("carriers.up"), color: SERIES_COLORS[1], values: s.map((p) => p.txBps / 1e6) },
                ]}
                label={`${t("carriers.title")} · ${i.name}`}
                unit="Mbps"
                fmt={(n) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2))}
                when={when}
              />
            )}
            {s.length > 0 && (
              <SeriesTable
                summary={t("seeTable")}
                head={[t("time"), t("carriers.down"), t("carriers.up"), `${t("carriers.down")} (${t("carriers.peak")})`, `${t("carriers.up")} (${t("carriers.peak")})`]}
                rows={() => s.map((p) => [when(p.t), bps(p.rxBps), bps(p.txBps), bps(p.rxPeakBps), bps(p.txPeakBps)])}
              />
            )}
          </article>
        )
      })}
    </section>
  )
}
