"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { RestPanel } from "@/components/wispdavor/RestPanel"
import { isOnline, pollOf } from "@/lib/wispdavor/routers"
import { RANGES, type Range } from "@/lib/wispdavor/hardware"
import type { WgView } from "@/lib/wispdavor/hardware-server"
import { CarriersBlock } from "./CarriersBlock"
import { HardwareBlock } from "./HardwareBlock"
import { LiveBlock } from "./LiveBlock"
import { TunnelBlock } from "./TunnelBlock"
import { when } from "./format"

const KEY = "wireguard.router"
const KEY_RANGE = "wireguard.rango"
const read = (k: string) => {
  try {
    return window.localStorage.getItem(k) ?? ""
  } catch {
    return ""
  }
}
const write = (k: string, v: string) => {
  try {
    window.localStorage.setItem(k, v)
  } catch {
    // Private window or blocked storage: the choice just isn't remembered.
  }
}

/**
 * /interno/equipos-telecom/wireguard (owner, 2026-11-28): one router at a time, chosen at the top (remembered on this
 * phone): its hardware and carrier traffic from the agent's reports (up to 6 months), a live reading over REST/API, its
 * place in the WireGuard tunnel and its access (user and password).
 */
export function WireguardApp() {
  const t = useTranslations("wireguard")
  // The remembered router and range (nothing on the server: the first render only says "Cargando…" either way).
  const [id, setId] = useState(() => (typeof window === "undefined" ? "" : read(KEY)))
  const [range, setRange] = useState<Range>(() => {
    const r = typeof window === "undefined" ? "" : read(KEY_RANGE)
    return (RANGES as readonly string[]).includes(r) ? (r as Range) : "24h"
  })
  // Bumped when the access settings are saved: the live reading starts over with them.
  const [restRev, setRestRev] = useState(0)
  const [view, setView] = useState<(WgView & { saver?: boolean }) | null>(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)
  const load = useCallback(async (router: string, rango: Range) => {
    const mine = ++seq.current
    setBusy(true)
    try {
      const r = await fetch(`/api/interno/wireguard?router=${encodeURIComponent(router)}&rango=${rango}`, { cache: "no-store" })
      if (!r.ok) throw new Error(String(r.status))
      const v = (await r.json()) as WgView & { saver?: boolean }
      if (mine !== seq.current) return
      setView(v)
      setError(false)
    } catch {
      if (mine === seq.current) setError(true)
    } finally {
      if (mine === seq.current) setBusy(false)
    }
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a router or range chosen: its figures
    void load(id, range)
  }, [id, range, load])
  // The stored figures move with the routers' reports: every 5 minutes while the tab is visible and automatic sync is on.
  const saver = view?.saver === true
  useEffect(() => {
    if (saver) return
    const h = window.setInterval(() => document.visibilityState === "visible" && void load(id, range), 300000)
    return () => window.clearInterval(h)
  }, [saver, id, range, load])
  const r = view?.router ?? null
  const choose = (v: string) => {
    setId(v)
    write(KEY, v)
  }
  const pick = (v: Range) => {
    setRange(v)
    write(KEY_RANGE, v)
  }
  if (!view) return <p className="mt-8 text-sm text-zinc-300">{error ? t("offline") : t("loading")}</p>
  if (!r)
    return (
      <div className="surface mt-8 grid gap-3 rounded-2xl p-5">
        <p className="text-sm text-zinc-300">{t("noRouters")}</p>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- another internal page: a full load (proxy.ts checks the session) */}
        <a href="/interno/software/wispdavor/routers" className="inline-flex min-h-10 w-fit items-center text-sm text-foreground underline decoration-white/30 underline-offset-4">
          {t("addRouter")}
        </a>
      </div>
    )
  const online = isOnline(r.lastSeenAt, pollOf(r.pollMinutes))
  return (
    <div className="mt-6 grid gap-6">
      <div className="surface grid gap-3 lg:sticky lg:top-2 lg:z-10 rounded-2xl p-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="grid gap-1 text-sm">
          <span className="text-zinc-300">{t("router")}</span>
          <select value={r.id} onChange={(e) => choose(e.target.value)} className="min-h-11 rounded-lg border border-white/15 bg-zinc-900 px-3 text-base text-foreground">
            {view.routers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
                {x.site ? ` · ${x.site}` : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="grid gap-1 text-sm">
          <span className="text-zinc-300" id="wg-range">
            {t("range")}
          </span>
          <div role="group" aria-labelledby="wg-range" className="flex flex-wrap gap-1">
            {RANGES.map((x) => (
              <button
                key={x}
                type="button"
                aria-pressed={range === x}
                onClick={() => pick(x)}
                className={`min-h-11 rounded-lg px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${range === x ? "bg-white text-zinc-950" : "border border-white/15 text-zinc-200 hover:text-foreground"}`}
              >
                {t(`ranges.${x}`)}
              </button>
            ))}
            <button type="button" onClick={() => void load(r.id, range)} disabled={busy} className="min-h-11 rounded-lg border border-white/15 px-3 text-sm text-zinc-200 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50">
              {busy ? t("loading") : t("refresh")}
            </button>
          </div>
        </div>
        <p className="font-mono text-xs text-zinc-400 sm:col-span-2">
          <span className={online ? "text-emerald-400" : "text-amber-400"}>● {online ? t("online") : t("silent")}</span>
          {" · "}
          {r.lastSeenAt ? t("lastSeen", { when: when(r.lastSeenAt) }) : t("never")}
          {" · "}
          {t("every", { n: r.pollMinutes })}
        </p>
        {error && <p className="text-sm text-amber-300 sm:col-span-2">{t("offline")}</p>}
      </div>
      <HardwareBlock view={view} range={range} />
      <CarriersBlock view={view} range={range} />
      <LiveBlock key={`live-${r.id}-${restRev}`} routerId={r.id} saver={saver} />
      <TunnelBlock tunnel={view.tunnel} />
      <section aria-labelledby="wg-access" className="surface grid gap-3 rounded-2xl p-5">
        <h2 id="wg-access" className="text-lg font-medium text-foreground">
          {t("access.title")}
        </h2>
        <p className="text-sm leading-relaxed text-zinc-300">{t("access.lead")}</p>
        <RestPanel key={`rest-${r.id}`} routerId={r.id} onSaved={() => setRestRev((n) => n + 1)} />
      </section>
    </div>
  )
}
