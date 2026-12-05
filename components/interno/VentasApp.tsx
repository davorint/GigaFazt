"use client"

import { useEffect, useId, useState, useSyncExternalStore } from "react"
import { useTranslations } from "next-intl"
import { useRouter, useSearchParams } from "next/navigation"
import { NumberField } from "@/components/mikrotik/NumberField"
import { TextField } from "@/components/mikrotik/TextField"
import { clientsServerSnapshot, clientsSnapshot, subscribeClients } from "@/lib/clients/store"
import { localToday } from "@/lib/clients/from-lead"
import { mxn } from "@/lib/materials/catalog"
import { BUILDING_STAGES, OPP_NEEDS, OPP_STAGES, buildingStage, linksOf, newOpportunity, newProspect, pipelineValue, type BuildingStage, type Opportunity, type OppNeed, type OppStage, type Prospect } from "@/lib/pipeline/model"
import { opportunitiesStore, prospectsStore } from "@/lib/pipeline/store"
import { siteLabel } from "@/lib/sites/model"
import { sitesServerSnapshot, sitesSnapshot, subscribeSites } from "@/lib/sites/store"
import { newSurvey } from "@/lib/survey/model"
import { saveSurvey, subscribeSurveys, surveysServerSnapshot, surveysSnapshot } from "@/lib/survey/store"
import { readState } from "@/lib/sync/state"

const BTN = "inline-flex min-h-10 w-fit items-center rounded-full border border-white/15 px-3.5 text-sm text-zinc-100 hover:bg-white/5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const PRIMARY = "h-11 w-fit rounded-full bg-white px-5 text-sm font-medium text-zinc-950 hover:bg-zinc-200 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const DANGER = "inline-flex min-h-10 w-fit items-center rounded-full border border-red-400/30 px-3.5 text-sm text-red-200 hover:bg-red-400/10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const INPUT = "h-11 w-full rounded-md border border-input bg-white/[0.03] px-2.5 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm [color-scheme:dark]"
const LABEL = "font-mono text-xs text-zinc-300"
const CARD = "grid gap-2 rounded-xl border p-3"

type View = "edificios" | "empresas"

/** /interno/admin/ventas (owner, 2026-12-05): buildings we're after (stage moves by itself) and business opportunities. */
export function VentasApp() {
  const t = useTranslations("ventas")
  const params = useSearchParams()
  const [view, setView] = useState<View>(params.get("vista") === "empresas" || params.get("o") ? "empresas" : "edificios")
  const pick = (v: View) => {
    setView(v)
    const u = new URL(window.location.href)
    u.searchParams.set("vista", v)
    u.searchParams.delete("p")
    u.searchParams.delete("o")
    window.history.replaceState(null, "", u)
  }
  return (
    <div className="mt-6 grid gap-6">
      <div role="tablist" aria-label={t("title")} className="flex gap-2">
        {(["edificios", "empresas"] as View[]).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => pick(v)} className={`${BTN} aria-selected:bg-white aria-selected:text-zinc-950`}>
            {t(`tabs.${v}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel">{view === "edificios" ? <Buildings focus={params.get("p") ?? ""} /> : <Businesses focus={params.get("o") ?? ""} />}</div>
    </div>
  )
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value)} className={INPUT} />
    </div>
  )
}

function SelectField<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  const id = useId()
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} className={INPUT}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

// ── Buildings ────────────────────────────────────────────────────────────────

function Buildings({ focus }: { focus: string }) {
  const t = useTranslations("ventas")
  const store = useSyncExternalStore(prospectsStore.subscribe, prospectsStore.snapshot, prospectsStore.serverSnapshot)
  const surveys = useSyncExternalStore(subscribeSurveys, surveysSnapshot, surveysServerSnapshot)
  const sites = useSyncExternalStore(subscribeSites, sitesSnapshot, sitesServerSnapshot)
  const clients = useSyncExternalStore(subscribeClients, clientsSnapshot, clientsServerSnapshot)
  const [adding, setAdding] = useState(false)
  if (!store.loaded || !surveys.loaded || !sites.loaded || !clients.loaded) return <p className="text-sm text-zinc-400">{t("loading")}</p>
  const today = localToday()
  const stageOf = (p: Prospect) => buildingStage(p, surveys.list, sites.list, clients.list)
  const rows = store.list.map((p) => ({ p, stage: stageOf(p) }))
  return (
    <div className="grid gap-5">
      <p className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-zinc-400">
        {BUILDING_STAGES.filter((s) => s !== "perdido").map((s) => (
          <span key={s}>{t("b.counts", { n: rows.filter((r) => r.stage === s).length, stage: t(`b.stages.${s}`) })}</span>
        ))}
      </p>
      {adding ? (
        <ProspectForm initial={null} onDone={() => setAdding(false)} />
      ) : (
        <button type="button" className={BTN} onClick={() => setAdding(true)}>
          {t("b.add")}
        </button>
      )}
      {BUILDING_STAGES.map((stage) => {
        const here = rows.filter((r) => r.stage === stage).sort((a, b) => (a.p.followUp || "9999").localeCompare(b.p.followUp || "9999") || a.p.name.localeCompare(b.p.name, "es"))
        if (!here.length && stage === "perdido") return null
        return (
          <section key={stage} aria-labelledby={`st-${stage}`} className="grid gap-2">
            <h2 id={`st-${stage}`} className="font-mono text-xs tracking-[0.2em] text-zinc-400 uppercase">
              {t(`b.stages.${stage}`)} · {here.length}
            </h2>
            {here.length ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {here.map(({ p, stage: st }) => (
                  <li key={p.id}>
                    <ProspectCard p={p} stage={st} today={today} focus={focus === p.id} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-zinc-400">{t("none")}</p>
            )}
          </section>
        )
      })}
    </div>
  )
}

function ProspectCard({ p, stage, today, focus }: { p: Prospect; stage: BuildingStage; today: string; focus: boolean }) {
  const t = useTranslations("ventas")
  const surveys = useSyncExternalStore(subscribeSurveys, surveysSnapshot, surveysServerSnapshot).list
  const sites = useSyncExternalStore(subscribeSites, sitesSnapshot, sitesServerSnapshot).list
  const router = useRouter()
  const [mode, setMode] = useState<"" | "edit" | "link" | "lost">(focus ? "edit" : "")
  const { survey, site } = linksOf(p, surveys, sites)
  // Opened from Hoy (?p=): brought into view.
  useEffect(() => {
    if (focus) document.getElementById(`p-${p.id}`)?.scrollIntoView({ block: "start" })
  }, [focus, p.id])
  const due = !!p.followUp && p.followUp <= today && stage !== "activo" && stage !== "perdido"
  const start = () => {
    const s = newSurvey()
    s.ident = { ...s.ident, name: p.name, address: p.address, municipality: p.municipality }
    // The contact goes along; its free-text role decides the survey's kind of contact when it says so.
    const role = /admin/i.test(p.contactRole) ? "administrador" : /comit/i.test(p.contactRole) ? "comite" : /manten/i.test(p.contactRole) ? "mantenimiento" : "otro"
    if (p.contactName || p.contactPhone) s.contacts = [{ id: `${s.id}-c`, role, name: p.contactName, phone: p.contactPhone, email: "", notes: p.contactRole }]
    saveSurvey(s)
    prospectsStore.save({ ...p, surveyId: s.id })
    router.push(`/interno/levantamientos?l=${s.id}`)
  }
  return (
    <article id={`p-${p.id}`} aria-labelledby={`pt-${p.id}`} className={`${CARD} ${due ? "border-amber-400/40" : "border-white/10"}`}>
      <h3 id={`pt-${p.id}`} className="text-base text-zinc-100">
        {p.name}
      </h3>
      <p className="text-xs text-zinc-400">
        {[p.address, p.municipality, p.apartments ? t("b.apartmentsShown", { n: p.apartments }) : "", [p.contactName, p.contactRole].filter(Boolean).join(", "), p.contactPhone].filter(Boolean).join(" · ")}
      </p>
      <p className="text-xs">
        {p.followUp && <span className={due ? "text-amber-200" : "text-zinc-400"}>{due ? `${t("due")} · ${p.followUp}` : t("followUpShown", { date: p.followUp })}</span>}
        {p.proposalAt && <span className="text-zinc-400"> · {t("b.proposalAt", { date: p.proposalAt.slice(0, 10) })}</span>}
        {p.lost && p.lostReason && <span className="text-red-200"> · {p.lostReason}</span>}
      </p>
      {p.notes && <p className="text-sm whitespace-pre-line text-zinc-300">{p.notes}</p>}
      {mode === "edit" ? (
        <ProspectForm initial={p} onDone={() => setMode("")} />
      ) : mode === "link" ? (
        <LinkForm p={p} onDone={() => setMode("")} />
      ) : mode === "lost" ? (
        <LostForm onCancel={() => setMode("")} onSave={(reason) => (prospectsStore.save({ ...p, lost: true, lostReason: reason }), setMode(""))} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN} onClick={() => setMode("edit")}>
            {t("edit")}
          </button>
          {!survey && !site && !p.lost && (
            <button type="button" className={BTN} onClick={start}>
              {t("b.startSurvey")}
            </button>
          )}
          {survey && (
            <a className={BTN} href={`/interno/levantamientos?l=${survey.id}`}>
              {t("b.openSurvey")}
            </a>
          )}
          {site && (
            <a className={BTN} href={`/interno/admin/despliegues?d=${site.id}`}>
              {t("b.openSite")}
            </a>
          )}
          {!p.lost && (
            <button type="button" className={BTN} onClick={() => setMode("link")}>
              {t("b.link")}
            </button>
          )}
          {stage === "levantamiento" && (
            <button type="button" className={BTN} onClick={() => prospectsStore.save({ ...p, proposalAt: new Date().toISOString() })}>
              {t("b.proposalSent")}
            </button>
          )}
          {p.lost ? (
            <button type="button" className={BTN} onClick={() => prospectsStore.save({ ...p, lost: false, lostReason: "" })}>
              {t("reopen")}
            </button>
          ) : (
            stage !== "activo" && (
              <button type="button" className={BTN} onClick={() => setMode("lost")}>
                {t("markLost")}
              </button>
            )
          )}
        </div>
      )}
    </article>
  )
}

function LostForm({ onSave, onCancel }: { onSave: (reason: string) => void; onCancel: () => void }) {
  const t = useTranslations("ventas")
  const [reason, setReason] = useState("")
  const [error, setError] = useState("")
  return (
    <div role="group" aria-label={t("markLost")} className="grid gap-2">
      <TextField label={t("lostReason")} value={reason} onChange={(v) => setReason(v.slice(0, 300))} />
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY} onClick={() => (reason.trim() ? onSave(reason.trim()) : setError(t("needLostReason")))}>
          {t("save")}
        </button>
        <button type="button" className={BTN} onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </div>
  )
}

function LinkForm({ p, onDone }: { p: Prospect; onDone: () => void }) {
  const t = useTranslations("ventas")
  const surveys = useSyncExternalStore(subscribeSurveys, surveysSnapshot, surveysServerSnapshot).list
  const sites = useSyncExternalStore(subscribeSites, sitesSnapshot, sitesServerSnapshot).list
  const [surveyId, setSurveyId] = useState(p.surveyId)
  const [siteId, setSiteId] = useState(p.siteId)
  return (
    <div role="group" aria-label={t("b.link")} className="grid gap-2">
      <SelectField label={t("b.linkSurvey")} value={surveyId} onChange={setSurveyId} options={[{ value: "", label: t("b.noLink") }, ...[...surveys].sort((a, b) => a.ident.name.localeCompare(b.ident.name, "es")).map((s) => ({ value: s.id, label: s.ident.name || s.id }))]} />
      <SelectField label={t("b.linkSite")} value={siteId} onChange={setSiteId} options={[{ value: "", label: t("b.noLink") }, ...[...sites].sort((a, b) => siteLabel(a).localeCompare(siteLabel(b), "es")).map((s) => ({ value: s.id, label: siteLabel(s) }))]} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY} onClick={() => (prospectsStore.save({ ...p, surveyId, siteId }), onDone())}>
          {t("save")}
        </button>
        <button type="button" className={BTN} onClick={onDone}>
          {t("cancel")}
        </button>
      </div>
    </div>
  )
}

function ProspectForm({ initial, onDone }: { initial: Prospect | null; onDone: () => void }) {
  const t = useTranslations("ventas")
  const [p, setP] = useState<Prospect>(() => initial ?? newProspect())
  const [error, setError] = useState("")
  const set = <K extends keyof Prospect>(k: K) => (v: Prospect[K]) => setP((x) => ({ ...x, [k]: v }))
  const save = () => {
    if (!p.name.trim()) return setError(t("b.needName"))
    prospectsStore.save({ ...p, name: p.name.trim(), by: p.by || readState().name })
    onDone()
  }
  return (
    <div role="group" aria-label={initial ? t("edit") : t("b.add")} className="grid gap-3 rounded-xl border border-white/15 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t("b.name")} value={p.name} onChange={(v) => set("name")(v.slice(0, 160))} />
        <TextField label={t("b.address")} value={p.address} onChange={(v) => set("address")(v.slice(0, 300))} />
        <TextField label={t("b.municipality")} value={p.municipality} onChange={(v) => set("municipality")(v.slice(0, 120))} />
        <NumberField label={t("b.apartments")} unit="" integer optional min={1} max={100000} value={p.apartments} onChange={set("apartments")} />
        <TextField label={t("b.contactName")} value={p.contactName} onChange={(v) => set("contactName")(v.slice(0, 120))} />
        <TextField label={t("b.contactRole")} value={p.contactRole} onChange={(v) => set("contactRole")(v.slice(0, 80))} />
        <TextField label={t("b.contactPhone")} value={p.contactPhone} onChange={(v) => set("contactPhone")(v.slice(0, 40))} />
        <TextField label={t("b.source")} value={p.source} onChange={(v) => set("source")(v.slice(0, 160))} hint={t("b.sourceHint")} />
        <DateField label={t("followUp")} value={p.followUp} onChange={set("followUp")} />
      </div>
      <TextField label={t("notes")} value={p.notes} onChange={(v) => set("notes")(v.slice(0, 4000))} />
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY} onClick={save}>
          {t("save")}
        </button>
        <button type="button" className={BTN} onClick={onDone}>
          {t("cancel")}
        </button>
        {initial && (
          <button type="button" className={DANGER} onClick={() => window.confirm(t("confirmRemove")) && (prospectsStore.remove(initial.id), onDone())}>
            {t("remove")}
          </button>
        )}
      </div>
    </div>
  )
}

// ── Businesses ───────────────────────────────────────────────────────────────

function Businesses({ focus }: { focus: string }) {
  const t = useTranslations("ventas")
  const store = useSyncExternalStore(opportunitiesStore.subscribe, opportunitiesStore.snapshot, opportunitiesStore.serverSnapshot)
  const [adding, setAdding] = useState(false)
  if (!store.loaded) return <p className="text-sm text-zinc-400">{t("loading")}</p>
  const today = localToday()
  const value = pipelineValue(store.list)
  return (
    <div className="grid gap-5">
      <p className="font-mono text-xs text-zinc-300">{t("o.value", { monthly: mxn(value.monthly), oneTime: mxn(value.oneTime) })}</p>
      {adding ? (
        <OpportunityForm initial={null} onDone={() => setAdding(false)} />
      ) : (
        <button type="button" className={BTN} onClick={() => setAdding(true)}>
          {t("o.add")}
        </button>
      )}
      {OPP_STAGES.map((stage) => {
        const here = store.list.filter((o) => o.stage === stage).sort((a, b) => (a.followUp || "9999").localeCompare(b.followUp || "9999") || b.createdAt.localeCompare(a.createdAt))
        if (!here.length && (stage === "perdido" || stage === "ganado")) return null
        return (
          <section key={stage} aria-labelledby={`os-${stage}`} className="grid gap-2">
            <h2 id={`os-${stage}`} className="font-mono text-xs tracking-[0.2em] text-zinc-400 uppercase">
              {t(`o.stages.${stage}`)} · {here.length}
            </h2>
            {here.length ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {here.map((o) => (
                  <li key={o.id}>
                    <OpportunityCard o={o} today={today} focus={focus === o.id} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-zinc-400">{t("none")}</p>
            )}
          </section>
        )
      })}
    </div>
  )
}

function OpportunityCard({ o, today, focus }: { o: Opportunity; today: string; focus: boolean }) {
  const t = useTranslations("ventas")
  const [mode, setMode] = useState<"" | "edit" | "lost">(focus ? "edit" : "")
  useEffect(() => {
    if (focus) document.getElementById(`o-${o.id}`)?.scrollIntoView({ block: "start" })
  }, [focus, o.id])
  const open = o.stage !== "ganado" && o.stage !== "perdido"
  const due = open && !!o.followUp && o.followUp <= today
  const move = (stage: OppStage) => (stage === "perdido" ? setMode("lost") : opportunitiesStore.save({ ...o, stage, lostReason: "" }))
  return (
    <article id={`o-${o.id}`} aria-labelledby={`ot-${o.id}`} className={`${CARD} ${due ? "border-amber-400/40" : "border-white/10"}`}>
      <h3 id={`ot-${o.id}`} className="flex flex-wrap items-baseline gap-2 text-base text-zinc-100">
        {o.company || t("o.noCompany")}
        {o.source === "web" && <span className="rounded border border-sky-300/40 px-1.5 py-0.5 font-mono text-[0.65rem] tracking-wide text-sky-200">{t("o.web")}</span>}
      </h3>
      <p className="text-xs text-zinc-400">
        {[t(`o.needs.${o.need}`), o.monthly ? t("o.valueShown", { monthly: mxn(o.monthly) }) : "", o.oneTime ? t("o.oneTimeShown", { amount: mxn(o.oneTime) }) : "", o.contactName, o.phone, o.email].filter(Boolean).join(" · ")}
      </p>
      {o.followUp && open && <p className={`text-xs ${due ? "text-amber-200" : "text-zinc-400"}`}>{due ? `${t("due")} · ${o.followUp}` : t("followUpShown", { date: o.followUp })}</p>}
      {o.stage === "perdido" && o.lostReason && <p className="text-xs text-red-200">{o.lostReason}</p>}
      {o.detail && <p className="text-sm whitespace-pre-line text-zinc-300">{o.detail}</p>}
      {o.notes && <p className="text-sm whitespace-pre-line text-zinc-400">{o.notes}</p>}
      {mode === "edit" ? (
        <OpportunityForm initial={o} onDone={() => setMode("")} />
      ) : mode === "lost" ? (
        <LostForm onCancel={() => setMode("")} onSave={(reason) => (opportunitiesStore.save({ ...o, stage: "perdido", lostReason: reason }), setMode(""))} />
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-40 flex-1">
            <SelectField label={t("o.stage")} value={o.stage} onChange={move} options={OPP_STAGES.map((s) => ({ value: s, label: t(`o.stages.${s}`) }))} />
          </div>
          <button type="button" className={BTN} onClick={() => setMode("edit")}>
            {t("edit")}
          </button>
        </div>
      )}
    </article>
  )
}

function OpportunityForm({ initial, onDone }: { initial: Opportunity | null; onDone: () => void }) {
  const t = useTranslations("ventas")
  const [o, setO] = useState<Opportunity>(() => initial ?? newOpportunity())
  const [error, setError] = useState("")
  const set = <K extends keyof Opportunity>(k: K) => (v: Opportunity[K]) => setO((x) => ({ ...x, [k]: v }))
  const save = () => {
    if (!o.company.trim()) return setError(t("o.needCompany"))
    opportunitiesStore.save({ ...o, company: o.company.trim(), by: o.by || readState().name })
    onDone()
  }
  return (
    <div role="group" aria-label={initial ? t("edit") : t("o.add")} className="grid gap-3 rounded-xl border border-white/15 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t("o.company")} value={o.company} onChange={(v) => set("company")(v.slice(0, 160))} />
        <SelectField<OppNeed> label={t("o.need")} value={o.need} onChange={set("need")} options={OPP_NEEDS.map((n) => ({ value: n, label: t(`o.needs.${n}`) }))} />
        <TextField label={t("o.contactName")} value={o.contactName} onChange={(v) => set("contactName")(v.slice(0, 120))} />
        <TextField label={t("o.phone")} value={o.phone} onChange={(v) => set("phone")(v.slice(0, 40))} />
        <TextField label={t("o.email")} value={o.email} onChange={(v) => set("email")(v.slice(0, 160))} />
        <NumberField label={t("o.monthly")} unit="MXN" optional precision={2} max={1e8} value={o.monthly} onChange={set("monthly")} />
        <NumberField label={t("o.oneTime")} unit="MXN" optional precision={2} max={1e8} value={o.oneTime} onChange={set("oneTime")} />
        <DateField label={t("followUp")} value={o.followUp} onChange={set("followUp")} />
      </div>
      <TextField label={t("o.detail")} value={o.detail} onChange={(v) => set("detail")(v.slice(0, 4000))} />
      <TextField label={t("notes")} value={o.notes} onChange={(v) => set("notes")(v.slice(0, 4000))} />
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY} onClick={save}>
          {t("save")}
        </button>
        <button type="button" className={BTN} onClick={onDone}>
          {t("cancel")}
        </button>
        {initial && (
          <button type="button" className={DANGER} onClick={() => window.confirm(t("confirmRemove")) && (opportunitiesStore.remove(initial.id), onDone())}>
            {t("remove")}
          </button>
        )}
      </div>
    </div>
  )
}
