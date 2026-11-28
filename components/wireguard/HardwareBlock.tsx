"use client"

import { useTranslations } from "next-intl"
import { LineChart, SERIES_COLORS } from "@/components/wispdavor/LineChart"
import type { Range } from "@/lib/wispdavor/hardware"
import type { WgView } from "@/lib/wispdavor/hardware-server"
import { bytes, duration, when } from "./format"
import { SeriesTable } from "./SeriesTable"

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0)

/** The router's hardware: the latest reading as cards, CPU / memory / temperature over the range. */
export function HardwareBlock({ view, range }: { view: WgView; range: Range }) {
  const t = useTranslations("wireguard")
  const l = view.latest
  const hw = view.hw
  const label = when
  const hasTemp = hw.some((p) => p.temp !== null)
  const avg = hw.length ? Math.round(hw.reduce((a, p) => a + p.cpu, 0) / hw.length) : 0
  const max = hw.length ? Math.max(...hw.map((p) => p.cpuMax)) : 0
  const cards: [string, string, string?][] = l
    ? [
        [t("hw.cpu"), `${l.cpu} %`],
        [t("hw.memory"), `${pct(l.mem, l.memTotal)} %`, t("hw.of", { used: bytes(l.mem), total: bytes(l.memTotal) })],
        [t("hw.disk"), `${pct(l.hdd, l.hddTotal)} %`, t("hw.of", { used: bytes(l.hdd), total: bytes(l.hddTotal) })],
        [t("hw.temp"), l.temp === null ? t("none") : `${l.temp} °C`, l.temp === null ? t("hw.noSensor") : undefined],
        [t("hw.volt"), l.volt === null ? t("none") : `${l.volt} V`, l.volt === null ? t("hw.noSensor") : undefined],
        [t("hw.uptime"), l.uptime === null ? t("none") : duration(l.uptime)],
      ]
    : []
  return (
    <section aria-labelledby="wg-hw" className="surface grid gap-4 rounded-2xl p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="wg-hw" className="text-lg font-medium text-foreground">
          {t("hw.title")}
        </h2>
        {l && <p className="font-mono text-xs text-zinc-400">{t("hw.readAt", { when: when(l.t) })}</p>}
      </div>
      {!l ? (
        <p className="text-sm text-zinc-300">{t("noData")}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {cards.map(([k, v, s]) => (
              <div key={k} className="rounded-xl border border-white/10 p-3">
                <dt className="text-xs text-zinc-400">{k}</dt>
                <dd className="mt-1 font-mono text-xl text-foreground">{v}</dd>
                {s && <dd className="mt-0.5 text-xs text-zinc-400">{s}</dd>}
              </div>
            ))}
          </dl>
          {hw.length > 1 && (
            <>
              <p className="text-sm text-zinc-300">{t("hw.takeaway", { avg, max })}</p>
              <div className="grid gap-6 lg:grid-cols-2">
                <div>
                  <h3 className="mb-1 text-sm text-zinc-200">{t("hw.chartCpu")}</h3>
                  <LineChart
                    times={hw.map((p) => p.t)}
                    series={[
                      { label: t("hw.cpuAvg"), color: SERIES_COLORS[0], values: hw.map((p) => p.cpu) },
                      ...(range === "30d" || range === "6m" ? [{ label: t("hw.cpuMax"), color: SERIES_COLORS[1], values: hw.map((p) => p.cpuMax) }] : []),
                    ]}
                    label={t("hw.chartCpu")}
                    unit="%"
                    fmt={(n) => `${Math.round(n)} %`}
                    when={label}
                  />
                </div>
                <div>
                  <h3 className="mb-1 text-sm text-zinc-200">{t("hw.chartMem")}</h3>
                  <LineChart times={hw.map((p) => p.t)} series={[{ label: t("hw.memory"), color: SERIES_COLORS[2], values: hw.map((p) => pct(p.mem, p.memTotal)) }]} label={t("hw.chartMem")} unit="%" fmt={(n) => `${Math.round(n)} %`} when={label} />
                </div>
                {hasTemp && (
                  <div>
                    <h3 className="mb-1 text-sm text-zinc-200">{t("hw.chartTemp")}</h3>
                    <LineChart times={hw.map((p) => p.t)} series={[{ label: t("hw.temp"), color: SERIES_COLORS[3], values: hw.map((p) => p.temp) }]} label={t("hw.chartTemp")} unit="°C" fmt={(n) => `${n.toFixed(0)} °C`} when={label} />
                  </div>
                )}
              </div>
              <SeriesTable
                summary={t("seeTable")}
                head={[t("time"), t("hw.cpu"), t("hw.cpuMax"), t("hw.memory"), t("hw.disk"), t("hw.temp")]}
                rows={() => hw.map((p) => [when(p.t), `${p.cpu} %`, `${p.cpuMax} %`, bytes(p.mem), bytes(p.hdd), p.temp === null ? t("none") : `${p.temp} °C`])}
              />
            </>
          )}
        </>
      )}
    </section>
  )
}
