"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { useTranslations } from "next-intl"
import { PickField } from "@/components/surveys/SurveyFields"
import { localToday } from "@/lib/clients/from-lead"
import { installsStore } from "@/lib/installs/store"
import type { Installation } from "@/lib/installs/model"
import { waitingReadings } from "@/lib/installs/outbox"
import { flushReadings } from "@/lib/installs/send"
import type { Reading } from "@/lib/installs/reading"
import { siteLabel, towerLabel } from "@/lib/sites/model"
import { sitesServerSnapshot, sitesSnapshot, subscribeSites } from "@/lib/sites/store"
import { InstallForm } from "./InstallForm"
import { InstallJob } from "./InstallJob"
import { LimitsPanel } from "./LimitsPanel"
import { useAccess } from "@/lib/team/me-client"
import { VideoPanel } from "./VideoPanel"

export const BTN = "inline-flex min-h-11 w-fit items-center rounded-full border border-white/15 px-4 text-sm text-zinc-100 hover:bg-white/5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-40"
export const PRIMARY = "inline-flex min-h-11 w-fit items-center rounded-full bg-white px-5 text-sm font-medium text-black hover:bg-zinc-200 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-40"

type Show = "abiertas" | "terminadas" | "todas"

/**
 * /interno/instalaciones (owner, 2026-11-28): the installation jobs (a new apartment, a new tower, more capacity), each
 * one's connection points from the deployment's Red óptica with the meter photo and dBm per point, readings waiting
 * for signal, the light limits and the day's body-cam videos.
 */
export function InstallsApp() {
  const t = useTranslations("instalaciones")
  const jobs = useSyncExternalStore(installsStore.subscribe, installsStore.snapshot, installsStore.serverSnapshot)
  const sites = useSyncExternalStore(subscribeSites, sitesSnapshot, sitesServerSnapshot)
  const [show, setShow] = useState<Show>("abiertas")
  const [site, setSite] = useState("")
  const [openId, setOpenId] = useState("")
  const [creating, setCreating] = useState(false)
  const access = useAccess()
  const tech = !access || (!access.admin && access.role === "tecnico")
  // Readings waiting for signal in this phone, and the ones sent from the outbox (the open job adds them to its list).
  const [waiting, setWaiting] = useState(0)
  const [flushMsg, setFlushMsg] = useState("")
  const [fresh, setFresh] = useState<Reading[]>([])
  const flushing = useRef(false)
  const refresh = useCallback(async () => setWaiting((await waitingReadings()).length), [])
  const flush = useCallback(async () => {
    if (flushing.current) return
    flushing.current = true
    try {
      const r = await flushReadings()
      if (r.sent.length) setFresh((f) => [...f, ...r.sent])
      if (r.sent.length || r.bad) setFlushMsg(t("outbox.sent", { sent: r.sent.length, bad: r.bad }))
    } finally {
      flushing.current = false
    }
    await refresh()
  }, [refresh, t])
  useEffect(() => {
    void flush()
    const on = () => void flush()
    window.addEventListener("online", on)
    return () => window.removeEventListener("online", on)
  }, [flush])
  // ?i=<id> opens a job (links from elsewhere, and the back button).
  useEffect(() => {
    const read = () => setOpenId(new URLSearchParams(window.location.search).get("i") ?? "")
    read()
    window.addEventListener("popstate", read)
    return () => window.removeEventListener("popstate", read)
  }, [])
  const open = (id: string) => {
    window.history.pushState(null, "", id ? `?i=${encodeURIComponent(id)}` : window.location.pathname)
    setOpenId(id)
    window.scrollTo({ top: 0 })
  }

  if (!jobs.loaded || !sites.loaded) return <p className="mt-6 text-sm text-zinc-400">{t("loading")}</p>
  const byId = new Map(sites.list.map((s) => [s.id, s]))
  const job = jobs.list.find((j) => j.id === openId)
  const outbox = waiting > 0 && (
    <div role="status" className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/30 px-4 py-3 text-sm text-amber-100">
      <span>{t("outbox.waiting", { n: waiting })}</span>
      <button type="button" className={BTN} onClick={() => void flush()}>
        {t("outbox.send")}
      </button>
    </div>
  )
  if (job)
    return (
      <div className="mt-6 grid gap-4">
        <a href={window.location.pathname} onClick={(e) => (e.preventDefault(), open(""))} className="w-fit text-sm text-zinc-300 underline decoration-white/30 underline-offset-4 hover:text-foreground">
          ← {t("back")}
        </a>
        {outbox}
        <InstallJob job={job} site={byId.get(job.siteId)} fresh={fresh} onQueued={() => void refresh()} />
      </div>
    )

  const list = jobs.list
    .filter((j) => (show === "todas" ? true : show === "abiertas" ? j.status === "abierta" : j.status === "terminada"))
    .filter((j) => !site || j.siteId === site)
    .sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.updatedAt.localeCompare(a.updatedAt))
  const today = localToday()
  const where = (j: Installation) => {
    const s = byId.get(j.siteId)
    const k = s ? s.towers.findIndex((x) => x.id === j.towerId) : -1
    return [s ? siteLabel(s) : "—", s && k >= 0 ? towerLabel(s.towers[k], k) : "", j.type === "departamento" ? j.apartment : ""].filter(Boolean).join(" · ")
  }
  return (
    <div className="mt-6 grid gap-6">
      {outbox}
      {flushMsg && <p role="status" className="text-sm text-emerald-300">{flushMsg}</p>}
      {/* Admins and the office create and assign jobs; a técnico installs the ones assigned to them (owner 2026-12-01). */}
      {!tech && creating ? (
        <InstallForm
          sites={sites.list}
          onCancel={() => setCreating(false)}
          onCreate={(j) => {
            installsStore.save(j)
            setCreating(false)
            open(j.id)
          }}
        />
      ) : !tech ? (
        <button type="button" className={PRIMARY} onClick={() => setCreating(true)}>
          + {t("new")}
        </button>
      ) : (
        <p className="text-sm text-zinc-400">{t("assignedOnly")}</p>
      )}
      <section aria-label={t("filters.label")} className="grid gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("filters.label")}>
          {(["abiertas", "terminadas", "todas"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)} className={`${BTN} aria-pressed:bg-white aria-pressed:text-black`}>
              {t(`filters.${k}`)}
            </button>
          ))}
        </div>
        {sites.list.length > 1 && (
          <div className="max-w-sm">
            <PickField label={t("filters.site")} value={site} onChange={setSite} options={[{ value: "", label: t("filters.allSites") }, ...sites.list.map((s) => ({ value: s.id, label: siteLabel(s) }))]} />
          </div>
        )}
        {!jobs.list.length ? (
          <p className="text-sm text-zinc-400">{t("none")}</p>
        ) : !list.length ? (
          <p className="text-sm text-zinc-400">{t("noneFiltered")}</p>
        ) : (
          <ul className="grid gap-2">
            {list.map((j) => (
              <li key={j.id}>
                <a
                  href={`?i=${encodeURIComponent(j.id)}`}
                  onClick={(e) => (e.preventDefault(), open(j.id))}
                  className={`grid gap-1 rounded-xl border px-4 py-3 hover:bg-white/5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${j.date === today ? "border-white/25" : "border-white/10"}`}
                >
                  <span className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">{t(`types.${j.type}`)}</span>
                    <span className={`font-mono text-xs ${j.status === "terminada" ? "text-emerald-300" : "text-amber-200"}`}>{t(`statuses.${j.status}`)}</span>
                  </span>
                  <span className="text-sm text-zinc-300">{where(j)}</span>
                  <span className="font-mono text-xs text-zinc-400">{[j.date, j.installers.join(", ")].filter(Boolean).join(" · ")}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <VideoPanel jobs={jobs.list} />
      {/* The light limits are admins' to set; a técnico sees them in each reading form. */}
      {!tech && <LimitsPanel />}
    </div>
  )
}
