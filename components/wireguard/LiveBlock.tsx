"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { readState } from "@/lib/sync/state"
import { bps } from "@/lib/wispdavor/rest"
import type { LiveView, RestView } from "@/lib/wispdavor/rest-server"
import { bytes } from "./format"

const headers = () => ({ "content-type": "application/json", "x-interno-nombre": encodeURIComponent(readState().name) })

/**
 * A direct reading over the router's REST/API connection (when one is set): every 30 s while the tab is visible and
 * automatic sync is on, else only with Actualizar. Remounted per router (key), so an answer never lands on another.
 */
export function LiveBlock({ routerId, saver }: { routerId: string; saver: boolean }) {
  const t = useTranslations("wireguard")
  const tr = useTranslations("wispdavor.rest")
  const [set, setSet] = useState<boolean | null>(null)
  const [live, setLive] = useState<LiveView | null>(null)
  const [msg, setMsg] = useState("")
  const [busy, setBusy] = useState(false)
  const loading = useRef(false)
  useEffect(() => {
    let alive = true
    fetch("/api/interno/routers/rest", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ rest: Record<string, RestView> }>) : null))
      .then((b) => alive && setSet(!!b?.rest?.[routerId]?.host))
      .catch(() => alive && setSet(false))
    return () => {
      alive = false
    }
  }, [routerId])
  const refresh = useCallback(async () => {
    if (loading.current) return
    loading.current = true
    setBusy(true)
    try {
      const r = await fetch("/api/interno/routers/rest", { method: "POST", headers: headers(), body: JSON.stringify({ id: routerId, action: "live" }) })
      const b = (await r.json().catch(() => ({}))) as { live?: LiveView; error?: string; detail?: string }
      if (!r.ok || !b.live) setMsg(tr.has(`errors.${b.error}`) ? `${tr(`errors.${b.error}`)}${b.detail ? ` (${b.detail})` : ""}` : String(b.error ?? r.status))
      else {
        setLive(b.live)
        setMsg("")
      }
    } catch {
      setMsg(tr("errors.offline"))
    } finally {
      loading.current = false
      setBusy(false)
    }
  }, [routerId, tr])
  useEffect(() => {
    if (!set) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the connection is set: a first reading
    void refresh()
    if (saver) return
    const h = window.setInterval(() => document.visibilityState === "visible" && void refresh(), 30000)
    return () => window.clearInterval(h)
  }, [set, saver, refresh])
  return (
    <section aria-labelledby="wg-live" className="surface grid gap-3 rounded-2xl p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="wg-live" className="text-lg font-medium text-foreground">
          {t("live.title")}
        </h2>
        {set && (
          <button type="button" onClick={() => void refresh()} disabled={busy} className="min-h-11 rounded-lg border border-white/15 px-3 text-sm text-zinc-200 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50">
            {busy ? t("loading") : t("refresh")}
          </button>
        )}
      </div>
      <p className="text-sm leading-relaxed text-zinc-300">{set === false ? t("live.off") : saver ? t("live.paused") : t("live.lead")}</p>
      {msg && <p className="text-sm text-amber-300">{msg}</p>}
      {live && (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                [t("live.board"), `${live.resource.board} · ${live.resource.version}`],
                [t("live.cpu"), `${live.resource.cpu} %`],
                [t("live.memory"), `${bytes(live.resource.memUsed)} / ${bytes(live.resource.memTotal)}`],
                [t("live.uptime"), live.resource.uptime],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="rounded-xl border border-white/10 p-3">
                <dt className="text-xs text-zinc-400">{k}</dt>
                <dd className="mt-1 font-mono text-sm wrap-anywhere text-foreground">{v}</dd>
              </div>
            ))}
          </dl>
          <div tabIndex={0} role="region" aria-label={t("interfacesTable")} className="overflow-x-auto rounded-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
            <table className="w-full text-left font-mono text-xs">
              <thead className="text-zinc-400">
                <tr>
                  <th scope="col" className="py-1.5 pr-4 font-normal">{t("live.iface")}</th>
                  <th scope="col" className="py-1.5 pr-4 font-normal">{t("carriers.down")}</th>
                  <th scope="col" className="py-1.5 font-normal">{t("carriers.up")}</th>
                </tr>
              </thead>
              <tbody className="text-zinc-200">
                {live.interfaces
                  .filter((i) => !i.disabled && i.running && !i.name.startsWith("<pppoe-"))
                  .map((i) => (
                    <tr key={i.name} className="border-t border-white/5">
                      <td className="py-1.5 pr-4">{i.name}</td>
                      <td className="py-1.5 pr-4">{bps(i.rx)}</td>
                      <td className="py-1.5">{bps(i.tx)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
