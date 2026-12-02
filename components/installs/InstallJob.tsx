"use client"

import { useCallback, useEffect, useState, useSyncExternalStore } from "react"
import { useTranslations } from "next-intl"
import { AreaField } from "@/components/surveys/SurveyFields"
import { clientLabel } from "@/lib/clients/model"
import { clientsServerSnapshot, clientsSnapshot, subscribeClients } from "@/lib/clients/store"
import { installsStore } from "@/lib/installs/store"
import { jobPoints, type Installation } from "@/lib/installs/model"
import { waitingReadings } from "@/lib/installs/outbox"
import { current, DEFAULT_LIMITS, type Limits, type Reading } from "@/lib/installs/reading"
import { NODE_KINDS, nodeTitle, type NodeKind, type OpticalNode } from "@/lib/optical/model"
import { pointKey, type Point } from "@/lib/optical/tree"
import { siteLabel, towerLabel, type Site } from "@/lib/sites/model"
import { saveSite, sitesSnapshot } from "@/lib/sites/store"
import { readState } from "@/lib/sync/state"
import { FieldNodeForm } from "./FieldNodeForm"
import { BTN, PRIMARY } from "./InstallsApp"
import { InstallersField } from "./InstallersField"
import { useAccess } from "@/lib/team/me-client"
import { ReadingForm } from "./ReadingForm"

const when = (iso: string) => (iso ? new Date(iso).toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "")
const dbm = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)} dBm`)
const TONE = { bien: "text-emerald-300", revisar: "text-red-300", omitido: "text-amber-200" } as const

/** One job: its points in path order, each with the light expected, the reading in force (photo, who, when), corrections and Medir / Corregir; Terminar once every point has one. */
export function InstallJob({ job, site, fresh, onQueued }: { job: Installation; site: Site | undefined; fresh: Reading[]; onQueued: () => void }) {
  const t = useTranslations("instalaciones")
  const access = useAccess()
  const clients = useSyncExternalStore(subscribeClients, clientsSnapshot, clientsServerSnapshot).list
  const [saved, setSaved] = useState<Reading[]>([])
  const [limits, setLimits] = useState<Limits>(DEFAULT_LIMITS)
  const [loadError, setLoadError] = useState(false)
  // Until the saved readings are in (or failed to come: no signal), a point can't tell "Medir" from "Corregir".
  const [loaded, setLoaded] = useState(false)
  const [queued, setQueued] = useState<Set<string>>(new Set())
  const [measuring, setMeasuring] = useState<Point | null>(null)
  const [adding, setAdding] = useState(false)
  const [note, setNote] = useState("")
  const kinds = Object.fromEntries(NODE_KINDS.map((k) => [k, t(`kinds.${k}`)])) as Record<NodeKind, string>

  const loadQueued = useCallback(async () => {
    const w = await waitingReadings()
    setQueued(new Set(w.filter((r) => r.fields.instalacion === job.id).map((r) => `${r.fields.elemento}:${r.fields.salida}:${r.fields.en}`)))
  }, [job.id])
  useEffect(() => {
    let live = true
    fetch(`/api/interno/instalaciones/lecturas?instalacion=${encodeURIComponent(job.id)}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status))
        const b = (await r.json()) as { readings: Reading[]; limits: Limits }
        if (!live) return
        setSaved(b.readings)
        setLimits(b.limits)
        setLoadError(false)
        setLoaded(true)
      })
      .catch(() => live && setLoadError(true))
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this phone's outbox once per job (external data, set when it arrives)
    void loadQueued()
    return () => {
      live = false
    }
  }, [job.id, loadQueued])

  const save = (p: Partial<Installation>) => installsStore.save({ ...(installsStore.list().find((x) => x.id === job.id) ?? job), ...p, updatedAt: new Date().toISOString() })
  const all = [...new Map([...saved, ...fresh.filter((r) => r.installationId === job.id)].map((r) => [r.id, r])).values()].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
  const inForce = current(all)
  const points = jobPoints(job, site)
  const done = points.filter((p) => inForce.has(pointKey(p)) || queued.has(pointKey(p))).length
  const closed = job.status === "terminada"
  const byNode = new Map((site?.optical ?? []).map((n) => [n.id, n]))
  const client = clients.find((c) => c.id === job.clientId)
  const tower = site ? site.towers.findIndex((x) => x.id === job.towerId) : -1

  const pointName = (p: Point) => {
    const n = byNode.get(p.nodeId)
    const side = n?.kind === "fbt" ? t(p.output === 1 ? "job.tapSide" : "job.throughSide") : t("job.output", { n: p.output })
    return [n ? nodeTitle(n, kinds) : "—", side, job.type === "departamento" ? t(p.at === "extremo" || n?.kind === "roseta" ? "job.atEnd" : "job.atBox") : "", p.apartment ? t("job.apartment", { a: p.apartment }) : ""].filter(Boolean).join(" · ")
  }

  /** A reading kept. A new apartment's drop end is also the client's light: the server keeps it in Clientes and says so. */
  const onSaved = (r: Reading, light: boolean) => {
    setSaved((s) => [...s, r])
    if (light) setNote(t("job.lightSaved"))
  }

  const addNode = (n: OpticalNode) => {
    const s = sitesSnapshot().list.find((x) => x.id === job.siteId)
    if (!s) return
    saveSite({ ...s, optical: [...s.optical, n], updatedAt: new Date().toISOString() })
    if (job.type !== "departamento") save({ nodeIds: [...job.nodeIds, n.id] })
    setAdding(false)
  }

  if (!site) return <p className="text-sm text-red-300">{t("job.noSite")}</p>
  const capacityChoices = job.type === "capacidad" ? site.optical.filter((n) => !n.retired && (!job.towerId || !n.place.towerId || n.place.towerId === job.towerId)) : []
  return (
    <article aria-labelledby="job-title" className="grid gap-5">
      <header className="grid gap-1">
        <h2 id="job-title" className="text-2xl font-light text-foreground">
          {t(`types.${job.type}`)} · {[siteLabel(site), tower >= 0 ? towerLabel(site.towers[tower], tower) : "", job.apartment].filter(Boolean).join(" · ")}
        </h2>
        <p className="font-mono text-xs text-zinc-400">{[job.date, job.installers.join(", "), t(`statuses.${job.status}`)].filter(Boolean).join(" · ")}</p>
        {client && <p className="text-sm text-zinc-300">{t("job.client", { name: clientLabel(client) })}</p>}
      </header>
      {/* Admins and the office reassign the job (a técnico away, another one takes it); a técnico only sees who it's for. */}
      {access && !(!access.admin && access.role === "tecnico") && (
        <div className="max-w-2xl">
          <InstallersField key={job.installers.join("|")} value={job.installers} onChange={(installers) => save({ installers })} />
        </div>
      )}
      {loadError && (
        <p role="alert" className="text-sm text-amber-100">
          {t("job.readingsError")}
        </p>
      )}
      {note && (
        <p role="status" className="text-sm text-emerald-300">
          {note}
        </p>
      )}
      {capacityChoices.length > 0 && !closed && (
        <fieldset className="grid gap-2 rounded-xl border border-white/10 p-3">
          <legend className="px-1 text-sm text-zinc-100">{t("job.include")}</legend>
          <p className="text-xs text-zinc-400">{t("job.includeHint")}</p>
          <div className="grid gap-1 sm:grid-cols-2">
            {capacityChoices.map((n) => (
              <label key={n.id} className="flex min-h-11 items-center gap-2 rounded-md px-2 text-sm text-zinc-200 hover:bg-white/5">
                <input type="checkbox" checked={job.nodeIds.includes(n.id)} onChange={(e) => save({ nodeIds: e.target.checked ? [...job.nodeIds, n.id] : job.nodeIds.filter((x) => x !== n.id) })} className="size-4 accent-white" />
                {nodeTitle(n, kinds)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <section aria-labelledby="points-title" className="grid gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="points-title" className="text-base font-medium text-foreground">
            {t("job.points", { n: points.length })}
          </h3>
          {points.length > 0 && <span className="font-mono text-xs text-zinc-400">{t("job.done", { n: done, total: points.length })}</span>}
        </div>
        {!points.length && <p className="text-sm text-zinc-400">{t("job.noPoints")}</p>}
        <ol className="grid gap-2">
          {points.map((p) => {
            const key = pointKey(p)
            const r = inForce.get(key)
            const history = all.filter((x) => `${x.nodeId}:${x.output}:${x.at}` === key && x.id !== r?.id)
            const isOpen = measuring && pointKey(measuring) === key
            return (
              <li key={key} className="grid gap-2 rounded-xl border border-white/10 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm text-zinc-100">{pointName(p)}</p>
                  <p className="font-mono text-xs text-zinc-400">{p.expected === null ? t("job.noExpected") : t("job.expected", { v: dbm(p.expected) })}</p>
                </div>
                {r ? (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="font-mono text-lg text-foreground">{dbm(r.dbm)}</span>
                    <span className={`font-mono text-xs ${TONE[r.status]}`}>{t(`job.status.${r.status}`)}</span>
                    {r.dbm !== null && <span className="font-mono text-xs text-zinc-400">{t("job.wavelength", { nm: r.wavelength })}</span>}
                    <span className="text-xs text-zinc-400">{t("job.by", { who: r.member || "—", when: when(r.measuredAt) })}</span>
                    {r.photoId && (
                      <a href={`/api/interno/campo/${r.photoId}`} target="_blank" rel="noreferrer" className="text-xs text-zinc-200 underline decoration-white/30 underline-offset-4">
                        {t("job.photo")}
                      </a>
                    )}
                    {r.status === "omitido" && <span className="text-xs text-amber-100">{t("job.omittedReason", { reason: r.reason })}</span>}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-400">{queued.has(key) ? t("job.waiting") : t("job.pending")}</p>
                )}
                {history.length > 0 && (
                  <details className="text-xs text-zinc-400">
                    <summary className="cursor-pointer py-2">{t("job.history", { n: history.length })}</summary>
                    <ul className="mt-1 grid gap-1">
                      {history.map((h) => {
                        const by = all.find((x) => x.replacesId === h.id)
                        return (
                          <li key={h.id} className="flex flex-wrap gap-x-3">
                            <span className="font-mono line-through">{dbm(h.dbm)}</span>
                            <span>{t("job.by", { who: h.member || "—", when: when(h.measuredAt) })}</span>
                            {by && <span>{t("job.replaced", { reason: by.reason })}</span>}
                            {h.photoId && (
                              <a href={`/api/interno/campo/${h.photoId}`} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                                {t("job.photo")}
                              </a>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </details>
                )}
                {isOpen ? (
                  <ReadingForm
                    job={job}
                    point={p}
                    name={pointName(p)}
                    replaces={r ?? null}
                    limits={limits}
                    onDone={(res) => {
                      setMeasuring(null)
                      if (res && typeof res === "object" && "reading" in res) onSaved(res.reading, !!res.light)
                      else {
                        setNote(t("reading.waiting"))
                        void loadQueued()
                        onQueued()
                      }
                    }}
                    onCancel={() => setMeasuring(null)}
                  />
                ) : (
                  !closed && (
                    <button type="button" className={BTN} disabled={!loaded && !loadError} onClick={() => setMeasuring(p)}>
                      {!loaded && !loadError ? t("loading") : r ? t("job.correct") : t("job.measure")}
                    </button>
                  )
                )}
              </li>
            )
          })}
        </ol>
      </section>
      {!closed &&
        (adding ? (
          <FieldNodeForm site={site} job={job} onAdd={addNode} onCancel={() => setAdding(false)} />
        ) : (
          <button type="button" className={BTN} onClick={() => setAdding(true)}>
            + {t("job.addField")}
          </button>
        ))}
      <div className="max-w-2xl">
        <AreaField label={t("job.notes")} value={job.notes} onChange={(notes) => save({ notes })} />
      </div>
      {closed ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-emerald-300">{t("job.finished", { who: job.closedBy || "—", when: when(job.closedAt) })}</p>
          <button type="button" className={BTN} onClick={() => save({ status: "abierta", closedAt: "", closedBy: "" })}>
            {t("job.reopen")}
          </button>
        </div>
      ) : (
        <div className="grid gap-2">
          <button type="button" className={PRIMARY} disabled={!points.length || done < points.length} onClick={() => save({ status: "terminada", closedAt: new Date().toISOString(), closedBy: readState().name })}>
            {t("job.finish")}
          </button>
          {points.length > 0 && done < points.length && <p className="text-xs text-zinc-400">{t("job.finishBlocked")}</p>}
        </div>
      )}
    </article>
  )
}
