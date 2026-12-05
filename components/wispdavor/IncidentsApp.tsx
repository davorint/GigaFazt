"use client"

import { useCallback, useEffect, useId, useMemo, useState, useSyncExternalStore } from "react"
import { useTranslations } from "next-intl"
import { NumberField } from "@/components/mikrotik/NumberField"
import { TextField } from "@/components/mikrotik/TextField"
import { newAdjustment } from "@/lib/adjustments/model"
import { adjustmentsStore } from "@/lib/adjustments/store"
import { clientLabel, type Client } from "@/lib/clients/model"
import { CAUSES, SCOPES, affected, availability, creditAdjustment, creditFor, credited, hoursOf, planned, type Cause, type Incident, type IncidentInput, type Scope } from "@/lib/incidents/model"
import { mxn } from "@/lib/materials/catalog"
import type { Site } from "@/lib/sites/model"
import { readState } from "@/lib/sync/state"
import { useAccess } from "@/lib/team/me-client"
import { useWispData } from "./useWispData"

const BTN = "inline-flex min-h-11 w-fit items-center rounded-full border border-white/15 px-4 text-sm text-zinc-100 hover:bg-white/5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-40"
const PRIMARY = "h-11 w-fit rounded-full bg-white px-5 text-sm font-medium text-zinc-950 hover:bg-zinc-200 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-40"
const DANGER = "inline-flex min-h-11 w-fit items-center rounded-full border border-red-400/30 px-4 text-sm text-red-200 hover:bg-red-400/10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const INPUT = "h-11 w-full rounded-md border border-input bg-white/[0.03] px-2.5 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm [color-scheme:dark]"
const LABEL = "grid content-start gap-1.5 text-xs text-zinc-300"

type RouterRow = { id: string; name: string; siteId: string }
type Filter = "abiertas" | "programadas" | "cerradas" | "todas"
const WINDOWS = [30, 90, 365] as const

const headers = () => ({ "content-type": "application/json", "x-interno-nombre": encodeURIComponent(readState().name) })
/** ISO ↔ the phone's local "YYYY-MM-DDTHH:mm" (datetime-local inputs). */
const toLocal = (iso: string) => {
  if (!iso) return ""
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : "")
const when = (iso: string) => new Date(iso).toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
/** The day and month (YYYY-MM-DD, YYYY-MM) an instant falls on in Mexico City. */
const mxDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date(iso))
/** "diciembre de 2026". */
const monthLong = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("es-MX", { month: "long", year: "numeric", timeZone: "UTC" })
const pct = (x: number) => `${(Math.floor(x * 10000) / 100).toLocaleString("es-MX", { minimumFractionDigits: 2 })} %`

/**
 * /interno/software/wispdavor/incidentes (owner, 2026-12-05): every outage the routers detected plus the ones the team
 * records (fiber cut, planned maintenance, carrier, power), with cause, ticket, what it hit, availability per deployment,
 * and the credits an admin decides (Ajustes "falla", one per client and incident).
 */
export function IncidentsApp() {
  const t = useTranslations("wispdavor.incidentes")
  const access = useAccess()
  const admin = access?.admin === true
  const canEdit = admin || access?.role === "oficina"
  const d = useWispData()
  const [data, setData] = useState<{ incidents: Incident[]; routers: RouterRow[] } | null>(null)
  const [error, setError] = useState(false)
  const [filter, setFilter] = useState<Filter>("abiertas")
  const [site, setSite] = useState("")
  const [adding, setAdding] = useState(false)
  // Set with the list (reading the clock while rendering breaks the prerender).
  const [now, setNow] = useState("")

  const load = useCallback(async () => {
    const r = await fetch("/api/interno/incidentes", { cache: "no-store" }).catch(() => null)
    if (!r?.ok) return setError(true)
    setError(false)
    setNow(new Date().toISOString())
    setData((await r.json()) as { incidents: Incident[]; routers: RouterRow[] })
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the list comes from the server once the page opens
    void load()
  }, [load])

  const sites = useMemo(() => [...d.sites].sort((a, b) => a.name.localeCompare(b.name, "es")), [d.sites])
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name || t("noSite")
  if (error && !data)
    return (
      <div className="mt-6 grid gap-3">
        <p role="alert" className="text-sm text-amber-200">
          {t("offline")}
        </p>
        <button type="button" className={BTN} onClick={() => void load()}>
          {t("retry")}
        </button>
      </div>
    )
  if (!data) return <p className="mt-6 text-sm text-zinc-400">{t("loading")}</p>

  const routerName = (id: string) => data.routers.find((r) => r.id === id)?.name ?? ""
  const shown = data.incidents.filter((i) => {
    if (site && i.siteId !== site) return false
    const isPlanned = planned(i, now)
    const open = !isPlanned && (!i.endedAt || i.endedAt > now)
    if (filter === "abiertas") return open
    if (filter === "programadas") return isPlanned
    if (filter === "cerradas") return !open && !isPlanned
    return true
  })
  const nowMs = Date.parse(now)
  const withIncidents = sites.filter((s) => data.incidents.some((i) => i.siteId === s.id) || d.clients.some((c) => c.siteId === s.id))

  return (
    <div className="mt-6 grid gap-6">
      {error && (
        <p role="alert" className="text-sm text-amber-200">
          {t("offline")}
        </p>
      )}
      <section aria-labelledby="inc-avail" className="grid gap-3">
        <h2 id="inc-avail" className="text-lg font-light text-foreground">
          {t("availTitle")}
        </h2>
        <p className="text-sm text-zinc-300">{t("availLead")}</p>
        {withIncidents.length ? (
          <ul className="grid gap-3">
            {withIncidents.map((s) => (
              <li key={s.id} className="grid gap-2 rounded-xl border border-white/10 p-3">
                <h3 className="text-sm text-zinc-100">{s.name}</h3>
                <dl className="grid grid-cols-3 gap-2">
                  {WINDOWS.map((w) => {
                    const a = availability(data.incidents, s.id, nowMs - w * 86400000, nowMs)
                    return (
                      <div key={w} className="grid content-start gap-0.5">
                        <dt className="text-xs text-zinc-400">{t("colDays", { days: w })}</dt>
                        <dd className={`font-mono text-sm ${a.ratio < 0.995 ? "text-amber-200" : "text-emerald-300"}`}>{pct(a.ratio)}</dd>
                        <dd className="text-xs leading-snug text-zinc-400">{t("availDown", { h: a.downHours })}</dd>
                        {a.partialHours > 0 && <dd className="text-xs leading-snug text-zinc-400">{t("availPartial", { h: a.partialHours })}</dd>}
                      </div>
                    )
                  })}
                </dl>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-400">{t("noSites")}</p>
        )}
      </section>

      <section aria-labelledby="inc-list" className="grid gap-3">
        <h2 id="inc-list" className="text-lg font-light text-foreground">
          {t("listTitle")}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={LABEL}>
            <span className="font-mono">{t("filter")}</span>
            <select className={INPUT} value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
              {(["abiertas", "programadas", "cerradas", "todas"] as Filter[]).map((f) => (
                <option key={f} value={f}>
                  {t(`filters.${f}`)}
                </option>
              ))}
            </select>
          </label>
          <label className={LABEL}>
            <span className="font-mono">{t("site")}</span>
            <select className={INPUT} value={site} onChange={(e) => setSite(e.target.value)}>
              <option value="">{t("allSites")}</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {canEdit &&
          (adding ? (
            <IncidentForm
              sites={sites}
              clients={d.clients}
              initial={null}
              onCancel={() => setAdding(false)}
              onSaved={() => {
                setAdding(false)
                void load()
              }}
            />
          ) : (
            <button type="button" className={BTN} onClick={() => setAdding(true)}>
              {t("add")}
            </button>
          ))}
        {shown.length ? (
          <ol className="grid gap-3">
            {shown.map((i) => (
              <li key={i.id}>
                <IncidentCard
                  i={i}
                  now={now}
                  siteName={siteName(i.siteId)}
                  routerName={routerName(i.routerId)}
                  sites={sites}
                  clients={d.clients}
                  canEdit={canEdit}
                  admin={admin}
                  onChange={() => void load()}
                />
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-zinc-400">{t("none")}</p>
        )}
      </section>
    </div>
  )
}

function IncidentCard({ i, now, siteName, routerName, sites, clients, canEdit, admin, onChange }: { i: Incident; now: string; siteName: string; routerName: string; sites: Site[]; clients: Client[]; canEdit: boolean; admin: boolean; onChange: () => void }) {
  const t = useTranslations("wispdavor.incidentes")
  const [editing, setEditing] = useState(false)
  const [crediting, setCrediting] = useState(false)
  const [msg, setMsg] = useState("")
  const hit = affected(i, clients, mxDay(i.startedAt))
  const isPlanned = planned(i, now)
  const open = !isPlanned && (!i.endedAt || i.endedAt > now)
  const s = sites.find((x) => x.id === i.siteId)
  const reach =
    i.scope === "torres"
      ? t("reach.torres", { towers: i.towerIds.map((id) => s?.towers.find((x) => x.id === id)?.name || "?").join(", ") || "—" })
      : i.scope === "clientes"
        ? t("reach.clientes", { n: i.clientIds.length })
        : t("reach.sitio")
  const remove = async () => {
    if (!window.confirm(t("confirmRemove"))) return
    const r = await fetch("/api/interno/incidentes", { method: "POST", headers: headers(), body: JSON.stringify({ action: "remove", id: i.id }) }).catch(() => null)
    if (r?.ok) onChange()
    else setMsg(t("saveError"))
  }
  // A recorded outage still open ends with one tap (detected ones end when the router sees service back).
  const endNow = async () => {
    const r = await fetch("/api/interno/incidentes", { method: "POST", headers: headers(), body: JSON.stringify({ action: "update", id: i.id, endedAt: new Date().toISOString() }) }).catch(() => null)
    if (r?.ok) onChange()
    else setMsg(t("saveError"))
  }
  return (
    <article aria-labelledby={`inc-${i.id}`} className={`grid gap-2 rounded-2xl border p-4 ${open ? "border-red-400/50" : isPlanned ? "border-amber-300/40" : "border-white/10"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`inc-${i.id}`} className="text-base text-zinc-100">
          {`${siteName} · ${i.cause ? t(`causes.${i.cause}`) : t("noCause")}`}
        </h3>
        <span className={`font-mono text-xs ${open ? "text-red-300" : isPlanned ? "text-amber-200" : "text-zinc-400"}`}>{open ? t("open") : isPlanned ? t("planned") : t("closed")}</span>
      </div>
      <p className="text-sm text-zinc-300">
        {t("span", { from: when(i.startedAt), to: i.endedAt ? when(i.endedAt) : t("stillOpen"), hours: hoursOf(i, now) })}
      </p>
      <p className="text-xs text-zinc-400">
        {[i.kind === "manual" ? t("byHand", { by: i.createdBy || "—" }) : t("detected", { kind: t(`kinds.${i.kind}`), router: routerName || "—" }), reach, t("affected", { n: hit.length }), i.ticket ? t("ticketShown", { ticket: i.ticket }) : ""]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {i.note && <p className="text-sm whitespace-pre-line text-zinc-200">{i.note}</p>}
      {!i.cause && i.kind !== "manual" && <p className="text-xs text-amber-200">{t("needCause")}</p>}
      {i.creditedCount > 0 && <p className="text-xs text-emerald-300">{t("creditedLine", { n: i.creditedCount, when: when(i.creditedAt), by: i.creditedBy || "—" })}</p>}
      {msg && (
        <p role="status" className="text-sm text-zinc-200">
          {msg}
        </p>
      )}
      {editing ? (
        <IncidentForm
          sites={sites}
          clients={clients}
          initial={i}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            onChange()
          }}
        />
      ) : crediting ? (
        <CreditForm
          i={i}
          hit={hit}
          onDone={(n) => {
            setCrediting(false)
            if (n) {
              setMsg(t("creditedNow", { n }))
              onChange()
            }
          }}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <button type="button" className={BTN} onClick={() => (setMsg(""), setEditing(true))}>
              {t("edit")}
            </button>
          )}
          {admin && i.cause !== "sin-falla" && !isPlanned && (
            <button type="button" className={BTN} onClick={() => (setMsg(""), setCrediting(true))}>
              {t("credit")}
            </button>
          )}
          {canEdit && i.kind === "manual" && open && (
            <button type="button" className={BTN} onClick={() => void endNow()}>
              {t("endNow")}
            </button>
          )}
          {canEdit && i.kind === "manual" && i.creditedCount === 0 && (
            <button type="button" className={DANGER} onClick={() => void remove()}>
              {t("remove")}
            </button>
          )}
        </div>
      )}
    </article>
  )
}

/** Record one (initial null) or change one: a detected one keeps its deployment, start and end. */
function IncidentForm({ sites, clients, initial, onCancel, onSaved }: { sites: Site[]; clients: Client[]; initial: Incident | null; onCancel: () => void; onSaved: () => void }) {
  const t = useTranslations("wispdavor.incidentes")
  const id = useId()
  const manual = !initial || initial.kind === "manual"
  const [siteId, setSiteId] = useState(initial?.siteId ?? "")
  const [cause, setCause] = useState<Cause | "">(initial?.cause ?? (initial ? "" : "fibra"))
  const [from, setFrom] = useState(toLocal(initial?.startedAt ?? new Date().toISOString()))
  const [to, setTo] = useState(toLocal(initial?.endedAt ?? ""))
  const [scope, setScope] = useState<Scope>(initial?.scope ?? "sitio")
  const [towerIds, setTowerIds] = useState<string[]>(initial?.towerIds ?? [])
  const [clientIds, setClientIds] = useState<string[]>(initial?.clientIds ?? [])
  const [ticket, setTicket] = useState(initial?.ticket ?? "")
  const [note, setNote] = useState(initial?.note ?? "")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const site = sites.find((s) => s.id === siteId)
  const siteClients = clients.filter((c) => c.siteId === siteId).sort((a, b) => clientLabel(a).localeCompare(clientLabel(b), "es"))
  const toggle = (l: string[], v: string) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v])
  const save = async () => {
    if (manual && !siteId) return setError(t("needSite"))
    if (manual && !from) return setError(t("needStart"))
    if (manual && to && to < from) return setError(t("badEnd"))
    if (scope === "torres" && !towerIds.length) return setError(t("needTowers"))
    if (scope === "clientes" && !clientIds.length) return setError(t("needClients"))
    const body: IncidentInput & { action: string; id?: string } = {
      action: initial ? "update" : "create",
      ...(initial ? { id: initial.id } : {}),
      cause,
      scope,
      towerIds: scope === "torres" ? towerIds : [],
      clientIds: scope === "clientes" ? clientIds : [],
      ticket,
      note,
      ...(manual ? { siteId, startedAt: fromLocal(from), endedAt: fromLocal(to) } : {}),
    }
    setBusy(true)
    const r = await fetch("/api/interno/incidentes", { method: "POST", headers: headers(), body: JSON.stringify(body) }).catch(() => null)
    setBusy(false)
    if (!r?.ok) return setError(t("saveError"))
    onSaved()
  }
  return (
    <div role="group" aria-label={initial ? t("edit") : t("add")} className="grid gap-3 rounded-xl border border-white/15 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {manual && (
          <label className={LABEL}>
            <span className="font-mono">{t("site")}</span>
            <select className={INPUT} value={siteId} onChange={(e) => (setSiteId(e.target.value), setTowerIds([]), setClientIds([]))}>
              <option value="">—</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={LABEL}>
          <span className="font-mono">{t("cause")}</span>
          <select className={INPUT} value={cause} onChange={(e) => setCause(e.target.value as Cause | "")}>
            {!manual && <option value="">{t("noCause")}</option>}
            {CAUSES.map((c) => (
              <option key={c} value={c}>
                {t(`causes.${c}`)}
              </option>
            ))}
          </select>
        </label>
        {manual && (
          <>
            <label className={LABEL} htmlFor={`${id}-f`}>
              <span className="font-mono">{t("start")}</span>
              <input id={`${id}-f`} type="datetime-local" className={INPUT} value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className={LABEL} htmlFor={`${id}-t`}>
              <span className="font-mono">{t("end")}</span>
              <input id={`${id}-t`} type="datetime-local" className={INPUT} value={to} min={from} onChange={(e) => setTo(e.target.value)} />
              <span className="text-zinc-400">{t("endHint")}</span>
            </label>
          </>
        )}
        <label className={LABEL}>
          <span className="font-mono">{t("scope")}</span>
          <select className={INPUT} value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
            {SCOPES.map((s) => (
              <option key={s} value={s}>
                {t(`scopes.${s}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {scope === "torres" && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 font-mono text-xs text-zinc-300">{t("towers")}</legend>
          {site?.towers.length ? (
            <div className="flex flex-wrap gap-2">
              {site.towers.map((tw) => (
                <label key={tw.id} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/15 px-3 text-sm text-zinc-100">
                  <input type="checkbox" checked={towerIds.includes(tw.id)} onChange={() => setTowerIds(toggle(towerIds, tw.id))} />
                  {tw.name || "—"}
                </label>
              ))}
            </div>
          ) : (
            <p className="text-sm text-zinc-400">{t("noTowers")}</p>
          )}
        </fieldset>
      )}
      {scope === "clientes" && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 font-mono text-xs text-zinc-300">{t("clients", { n: clientIds.length })}</legend>
          {siteClients.length ? (
            <ul className="grid max-h-72 gap-1 overflow-y-auto">
              {siteClients.map((c) => (
                <li key={c.id}>
                  <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-100">
                    <input type="checkbox" checked={clientIds.includes(c.id)} onChange={() => setClientIds(toggle(clientIds, c.id))} />
                    {[clientLabel(c), c.apartment].filter(Boolean).join(" · ")}
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-400">{t("noClients")}</p>
          )}
        </fieldset>
      )}
      <TextField label={t("ticket")} value={ticket} onChange={(v) => setTicket(v.slice(0, 80))} hint={t("ticketHint")} />
      <TextField label={t("note")} value={note} onChange={(v) => setNote(v.slice(0, 1000))} />
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY} disabled={busy} onClick={() => void save()}>
          {t("save")}
        </button>
        <button type="button" className={BTN} onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </div>
  )
}

/**
 * The admin's credit (owner: the admin decides each time, nothing suggested): days (each client's month ÷ 30 × days)
 * or a fixed amount, and the reason the client sees; one Ajuste "falla" per client in the month it started, skipping
 * who already has one for this incident.
 */
function CreditForm({ i, hit, onDone }: { i: Incident; hit: Client[]; onDone: (n: number) => void }) {
  const t = useTranslations("wispdavor.incidentes")
  const id = useId()
  // Followed live (and waited for): a credit made meanwhile, here or on another phone, is never made twice.
  const adj = useSyncExternalStore(adjustmentsStore.subscribe, adjustmentsStore.snapshot, adjustmentsStore.serverSnapshot)
  const done = credited(adj.list, i.id)
  const left = hit.filter((c) => !done.has(c.id))
  const [picked, setPicked] = useState<string[]>(() => left.map((c) => c.id))
  const [mode, setMode] = useState<"days" | "amount">("days")
  const [value, setValue] = useState<number | null>(null)
  const [reason, setReason] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const month = mxDay(i.startedAt).slice(0, 7)
  const by = mode === "days" ? { days: value ?? 0 } : { amount: value ?? 0 }
  const chosen = left.filter((c) => picked.includes(c.id))
  const total = chosen.reduce((s, c) => s + creditFor(c, month, by), 0)
  const save = async () => {
    if (!adj.loaded) return
    if (!chosen.length) return setError(t("needPicked"))
    if (!value || value <= 0) return setError(mode === "days" ? t("needDays") : t("needAmount"))
    if (!reason.trim()) return setError(t("needReason"))
    setBusy(true)
    const name = readState().name
    let n = 0
    for (const c of chosen) {
      const amount = creditFor(c, month, by)
      if (amount <= 0) continue
      adjustmentsStore.save(newAdjustment(creditAdjustment(c, month, amount, mode === "days" ? Math.min(31, Math.round(value)) : null, reason.trim().slice(0, 120), i.id, name)))
      n++
    }
    if (n) await fetch("/api/interno/incidentes", { method: "POST", headers: headers(), body: JSON.stringify({ action: "credited", id: i.id, count: n }) }).catch(() => null)
    setBusy(false)
    onDone(n)
  }
  return (
    <div role="group" aria-label={t("credit")} className="grid gap-3 rounded-xl border border-white/15 p-3">
      <p className="text-sm text-zinc-300">{t("creditLead", { month: monthLong(month), left: left.length, done: done.size })}</p>
      {!adj.loaded ? (
        <p className="text-sm text-zinc-400">{t("loading")}</p>
      ) : left.length ? (
        <>
          <fieldset className="grid gap-1">
            <legend className="mb-1 font-mono text-xs text-zinc-300">{t("creditWho", { n: chosen.length })}</legend>
            <ul className="grid max-h-72 gap-1 overflow-y-auto">
              {left.map((c) => (
                <li key={c.id}>
                  <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-100">
                    <input type="checkbox" checked={picked.includes(c.id)} onChange={() => setPicked((l) => (l.includes(c.id) ? l.filter((x) => x !== c.id) : [...l, c.id]))} />
                    {[clientLabel(c), c.apartment].filter(Boolean).join(" · ")}
                    {value ? <span className="ml-auto font-mono text-xs text-zinc-300">{mxn(creditFor(c, month, by))}</span> : null}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={LABEL} htmlFor={`${id}-m`}>
              <span className="font-mono">{t("creditMode")}</span>
              <select id={`${id}-m`} className={INPUT} value={mode} onChange={(e) => (setMode(e.target.value as "days" | "amount"), setValue(null))}>
                <option value="days">{t("modes.days")}</option>
                <option value="amount">{t("modes.amount")}</option>
              </select>
            </label>
            {mode === "days" ? (
              <NumberField label={t("days")} unit="d" integer optional min={1} max={31} value={value} onChange={setValue} />
            ) : (
              <NumberField label={t("amount")} unit="MXN" optional precision={2} max={1e5} value={value} onChange={setValue} />
            )}
          </div>
          <TextField label={t("reason")} value={reason} onChange={(v) => setReason(v.slice(0, 120))} hint={t("reasonHint")} />
          {value ? <p className="font-mono text-xs text-zinc-300">{t("creditTotal", { n: chosen.length, total: mxn(total) })}</p> : null}
        </>
      ) : (
        <p className="text-sm text-zinc-400">{t("nobodyLeft")}</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {left.length > 0 && (
          <button type="button" className={PRIMARY} disabled={busy} onClick={() => void save()}>
            {t("creditSave")}
          </button>
        )}
        <button type="button" className={BTN} onClick={() => onDone(0)}>
          {t("cancel")}
        </button>
      </div>
    </div>
  )
}
