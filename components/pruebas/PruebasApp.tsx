"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { checksFor, ROUTER_ROLES, type Role } from "@/lib/pruebas/catalog"
import type { Evidence, Result } from "@/lib/pruebas/server"
import { readState } from "@/lib/sync/state"
import { CheckCard } from "./CheckCard"

export const BTN =
  "inline-flex min-h-11 w-fit items-center rounded-full border border-white/15 px-4 text-sm text-zinc-100 hover:bg-white/5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-40"
export const SELECT =
  "h-11 w-full rounded-md border border-input bg-white/[0.03] px-2.5 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm [color-scheme:dark]"
export const headers = () => ({ "content-type": "application/json", "x-interno-nombre": encodeURIComponent(readState().name) })

type RouterRow = { id: string; name: string; lastSeenAt: string; served: boolean }
type View = { routers: RouterRow[]; results?: Result[]; evidence?: Record<string, Evidence> }

const DEVICE_KEY = "pruebas.equipo"
const roleKey = (id: string) => `pruebas.rol.${id}`
const read = (k: string) => {
  try {
    return window.localStorage.getItem(k) ?? ""
  } catch {
    return ""
  }
}
/**
 * A device's role: the OLT is "olt"; a router serving a deployment always "edificio" (read-only checks); another router
 * what it was said to be, else "edificio" too (nothing changes on a router until someone says it's a test one).
 */
const roleOf = (device: string, served = false): Role => {
  if (device === "olt") return "olt"
  if (served) return "edificio"
  const r = read(roleKey(device))
  return (ROUTER_ROLES as string[]).includes(r) ? (r as Role) : "edificio"
}
const write = (k: string, v: string) => {
  try {
    window.localStorage.setItem(k, v)
  } catch {
    // Blocked storage: the choice just isn't remembered.
  }
}

/**
 * /interno/equipos-telecom/pruebas (2026-12-02): one device at a time (a router with what it is, or the OLT), and its
 * checks (lib/pruebas/catalog.ts). Results are saved on the server for the team (and for fixing what failed).
 */
export function PruebasApp() {
  const t = useTranslations("pruebas")
  const [device, setDevice] = useState(() => (typeof window === "undefined" ? "" : read(DEVICE_KEY)))
  const [role, setRole] = useState<Role>(() => (typeof window === "undefined" ? "edificio" : roleOf(read(DEVICE_KEY))))
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState("")
  const seq = useRef(0)

  const load = useCallback(async (dev: string, rol: Role) => {
    const mine = ++seq.current
    const q = dev ? `?equipo=${encodeURIComponent(dev)}&rol=${rol}` : ""
    const r = await fetch(`/api/interno/pruebas${q}`, { cache: "no-store" }).catch(() => null)
    if (mine !== seq.current) return
    if (r?.status === 404 && dev) {
      // The remembered router was removed: back to choosing one.
      write(DEVICE_KEY, "")
      setDevice("")
      return
    }
    if (!r?.ok) {
      setError(r?.status === 403 ? "forbidden" : "error")
      return
    }
    setError("")
    setView((await r.json()) as View)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a device or role chosen: its checks and results
    void load(device, role)
  }, [device, role, load])

  const served = !!view?.routers.find((r) => r.id === device)?.served
  // A router found to serve a deployment once the list arrives: its role becomes "edificio".
  if (served && role !== "edificio") setRole("edificio")
  const pickDevice = (v: string) => {
    write(DEVICE_KEY, v)
    const r = roleOf(v, !!view?.routers.find((x) => x.id === v)?.served)
    setDevice(v)
    setRole(r)
  }
  const pickRole = (r: Role) => {
    write(roleKey(device), r)
    setRole(r)
  }

  if (error === "forbidden") return <p className="mt-6 text-sm text-zinc-300">{t("noAccess")}</p>
  if (!view)
    return error ? (
      <div className="mt-6 grid gap-3">
        <p role="alert" className="text-sm text-red-200">
          {t("loadError")}
        </p>
        <button type="button" className={BTN} onClick={() => void load(device, role)}>
          {t("retry")}
        </button>
      </div>
    ) : (
      <p className="mt-6 text-sm text-zinc-400">…</p>
    )
  const checks = device ? checksFor(role) : []
  const latest = new Map<string, Result>()
  for (const r of view.results ?? []) if (!latest.has(r.checkId) && r.role === role) latest.set(r.checkId, r)
  const done = checks.filter((c) => latest.get(c.id) && latest.get(c.id)!.verdict !== "omitida")
  const ok = done.filter((c) => latest.get(c.id)!.verdict === "pasa").length

  return (
    <div className="mt-6 grid gap-6">
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {t("loadError")}
        </p>
      )}
      <div className="grid gap-4 rounded-xl border border-white/15 p-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-xs text-zinc-300">
          <span className="font-mono">{t("device")}</span>
          <select className={SELECT} value={device} onChange={(e) => pickDevice(e.target.value)}>
            <option value="">—</option>
            {view.routers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
            <option value="olt">{t("olt")}</option>
          </select>
        </label>
        {device && device !== "olt" && served && <p className="self-end text-sm text-zinc-300">{t("servedOnly")}</p>}
        {device && device !== "olt" && !served && (
          <label className="grid gap-1.5 text-xs text-zinc-300">
            <span className="font-mono">{t("role")}</span>
            <select className={SELECT} value={role} onChange={(e) => pickRole(e.target.value as Role)}>
              {ROUTER_ROLES.map((r) => (
                <option key={r} value={r}>
                  {t(`roles.${r}`)}
                </option>
              ))}
            </select>
          </label>
        )}
        {device && <p className="text-sm text-zinc-300 sm:col-span-2">{t(`roleHint.${role}`)}</p>}
        {!view.routers.length && <p className="text-sm text-zinc-300 sm:col-span-2">{t("noRouters")}</p>}
      </div>
      {device && (
        <>
          <p className="font-mono text-xs text-zinc-300" aria-live="polite">
            {t("progress", { done: done.length, total: checks.length, ok, bad: done.length - ok })}
          </p>
          <ol className="grid gap-4">
            {checks.map((c) => (
              <li key={c.id}>
                <CheckCard
                  check={c}
                  device={device}
                  role={role}
                  last={latest.get(c.id) ?? null}
                  history={(view.results ?? []).filter((r) => r.checkId === c.id && r.role === role)}
                  evidence={view.evidence?.[c.id] ?? null}
                  onChange={() => void load(device, role)}
                />
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  )
}
