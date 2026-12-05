"use client"

import { useEffect, useState } from "react"
import { useTranslations } from "next-intl"
import { AutoNoticesPanel } from "./AutoNoticesPanel"
import { TextField } from "@/components/mikrotik/TextField"
import { DateField, PickField } from "@/components/surveys/SurveyFields"
import { PRIMARY, SMALL } from "@/components/finance/FinParts"
import { localToday } from "@/lib/clients/from-lead"
import { clientLabel, type Client } from "@/lib/clients/model"
import { saveClients } from "@/lib/clients/store"
import { whatsappHref } from "@/lib/contact"
import { mxn } from "@/lib/materials/catalog"
import { ledger, payBy as lastDayToPay } from "@/lib/payments/model"
import { siteLabel } from "@/lib/sites/model"
import { readState } from "@/lib/sync/state"
import { cutLists } from "@/lib/wispdavor/cortes"
import { MANUAL_TEMPLATES, MAX_PER_SEND, TEMPLATES, TEMPLATE_IDS, fill, waNumber, type TemplateId } from "@/lib/wispdavor/whatsapp"
import { portalUrl } from "./PortalAdmin"
import { useWispData } from "./useWispData"

const AUDIENCES = ["porVencer", "atrasados", "reconectar", "activos", "despliegue"] as const
type Audience = (typeof AUDIENCES)[number]
type Link = { clientId: string; token: string; revokedAt: string }

/** "10 de diciembre" from YYYY-MM-DD. */
const dayLabel = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("es-MX", { day: "numeric", month: "long" }) : "")
/**
 * The last day to pay before a cut: the 10th of this month (Cobranza: late on the 11th) while it hasn't passed; after it
 * (clients already late), three days from today, so a notice never names a date in the past.
 */
const payBy = (today: string) => {
  if (Number(today.slice(8, 10)) <= 10) return `${today.slice(0, 7)}-10`
  const d = new Date(`${today}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 3)
  return d.toISOString().slice(0, 10)
}
/** The notice that fits each audience (still changeable). */
const TEMPLATE_FOR: Partial<Record<Audience, TemplateId>> = { porVencer: "recordatorio", atrasados: "corte" }

/** /interno/software/wispdavor/avisos: notices by WhatsApp, through the Cloud API when configured, else one-tap links. */
export function NoticesApp() {
  const t = useTranslations("wispdavor.avisos")
  const d = useWispData()
  const [template, setTemplate] = useState<TemplateId>("recordatorio")
  const [audience, setAudience] = useState<Audience>("porVencer")
  const [site, setSite] = useState("")
  const [place, setPlace] = useState("")
  const [date, setDate] = useState("")
  const [detail, setDetail] = useState("")
  /** "" = the default, day 10 of this month (set once the page has the date). */
  const [cutDateTyped, setCutDate] = useState("")
  const [api, setApi] = useState<boolean | null>(null)
  const [links, setLinks] = useState<Link[]>([])
  const [state, setState] = useState<"idle" | "sending" | "done">("idle")
  const [result, setResult] = useState({ ok: 0, bad: 0 })
  const [failed, setFailed] = useState<string[]>([])
  useEffect(() => {
    void (async () => {
      try {
        const [w, p] = await Promise.all([fetch("/api/interno/whatsapp", { cache: "no-store" }), fetch("/api/interno/portal", { cache: "no-store" })])
        setApi(w.ok ? Boolean(((await w.json()) as { configured?: boolean }).configured) : false)
        if (p.ok) setLinks((((await p.json()) as { links?: Link[] }).links ?? []).filter((l) => !l.revokedAt))
      } catch {
        setApi(false)
      }
    })()
  }, [])
  if (!d.loaded) return null
  const today = localToday()
  const cutDate = cutDateTyped || payBy(today)
  const restoreIds = new Set(cutLists(d.clients, d.payments, today, d.adjustments).restore.map((r) => r.clientId))
  const withService = d.clients.filter((c) => c.services.some((s) => s.status !== "cancelado"))
  const who: Client[] = withService.filter((c) => {
    if (audience === "activos") return true
    if (audience === "despliegue") return !!site && c.siteId === site
    if (audience === "reconectar") return restoreIds.has(c.id)
    const st = ledger(c, d.payments, today, d.adjustments).status
    return audience === "atrasados" ? st === "atrasado" : st === "por-vencer"
  })
  const link = (c: Client) => {
    const l = links.find((x) => x.clientId === c.id)
    return l ? portalUrl(l.token) : `${window.location.origin}/clientes`
  }
  const values = (c: Client): string[] => {
    const first = c.name.trim().split(/\s+/)[0] || clientLabel(c)
    const l = ledger(c, d.payments, today, d.adjustments)
    if (template === "reconexion") return [first]
    if (template === "mantenimiento") return [first, place, dayLabel(date), detail]
    if (template === "corte") return [first, mxn(l.owed), dayLabel(cutDate), link(c)]
    // The last day to pay the month due (its due date + 9: the 10th), never the due date itself (a reminder on the
    // 28th used to say "pay by the 1st"); one already past reads as three days from today.
    const last = lastDayToPay(l.nextDue)
    const due = last && last >= today ? last : payBy(today)
    return [first, mxn(l.owed > 0 ? l.owed : l.nextCharge), dayLabel(due), link(c)]
  }
  // A cut-off notice only to who owes something (never "you owe $0.00") and has no payment promise still standing (they
  // aren't cut: Cortes and the automatic notice skip them too).
  const targets = template === "corte" ? who.filter((c) => ledger(c, d.payments, today, d.adjustments).owed > 0.005 && !(c.promiseDate && c.promiseDate >= today)) : who
  const promisedOut = template === "corte" ? who.filter((c) => c.promiseDate && c.promiseDate >= today && ledger(c, d.payments, today, d.adjustments).owed > 0.005).length : 0
  const rows = targets.map((c) => ({ c, phone: waNumber(c.whatsapp || c.phone), values: values(c) }))
  // Maintenance needs its place, date and detail before anything goes out.
  const incomplete = template === "mantenimiento" && (!place.trim() || !date || !detail.trim())
  const ready = incomplete ? [] : rows.filter((r) => r.phone)
  const missing = rows.length - ready.length
  /** Payment notices count as Cobranza's reminder of today (its reminder walk then skips these clients). */
  const markReminded = (ids: string[]) => {
    if (template !== "recordatorio" && template !== "corte") return
    const now = new Date().toISOString()
    const changed = d.clients.filter((c) => ids.includes(c.id) && c.remindedAt !== today).map((c) => ({ ...c, remindedAt: today, updatedAt: now }))
    if (changed.length) saveClients(changed)
  }
  const send = async () => {
    if (!window.confirm(t("confirmSend", { template: t(`templates.${template}`), n: ready.length }))) return
    setState("sending")
    let ok = 0
    let bad = 0
    const sentIds: string[] = []
    const failedIds: string[] = []
    for (let i = 0; i < ready.length; i += MAX_PER_SEND) {
      const batch = ready.slice(i, i + MAX_PER_SEND)
      try {
        const r = await fetch("/api/interno/whatsapp", {
          method: "POST",
          headers: { "content-type": "application/json", "x-interno-nombre": encodeURIComponent(readState().name) },
          body: JSON.stringify({ template, items: batch.map((x) => ({ clientId: x.c.id, phone: x.phone, values: x.values })) }),
        })
        const b = (await r.json().catch(() => ({}))) as { results?: { clientId: string; ok: boolean }[] }
        const res = b.results ?? []
        for (const x of batch) (res.find((y) => y.clientId === x.c.id)?.ok ? sentIds : failedIds).push(x.c.id)
      } catch {
        failedIds.push(...batch.map((x) => x.c.id))
      }
    }
    ok = sentIds.length
    bad = failedIds.length
    markReminded(sentIds)
    setFailed(failedIds)
    setResult({ ok, bad })
    setState("done")
  }
  return (
    <div className="mt-6 grid gap-8">
      <p className="text-sm text-zinc-300">{t("lead")}</p>
      {api !== null && <p className={`text-xs ${api ? "text-emerald-300" : "text-amber-200"}`}>{api ? t("apiOn") : t("apiOff")}</p>}
      <AutoNoticesPanel configured={api} />
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <PickField label={t("template")} value={template} onChange={setTemplate} options={MANUAL_TEMPLATES.map((x) => ({ value: x, label: t(`templates.${x}`) }))} />
        <PickField
          label={t("audience")}
          value={audience}
          onChange={(a) => {
            setAudience(a)
            const tpl = TEMPLATE_FOR[a]
            if (tpl) setTemplate(tpl)
          }}
          options={AUDIENCES.map((x) => ({ value: x, label: t(`audiences.${x}`) }))} />
        {audience === "despliegue" && <PickField label={t("site")} value={site} onChange={setSite} options={[{ value: "", label: "—" }, ...d.sites.map((s) => ({ value: s.id, label: siteLabel(s) }))]} />}
        {template === "corte" && <DateField label={t("cutDate")} value={cutDate} onChange={setCutDate} />}
        {template === "mantenimiento" && (
          <>
            <TextField label={t("place")} value={place} onChange={setPlace} />
            <DateField label={t("date")} value={date} onChange={setDate} />
            <TextField label={t("detail")} value={detail} onChange={setDetail} />
          </>
        )}
      </div>
      <div className="grid gap-2">
        <p className="text-sm text-zinc-200">{t("count", { n: ready.length })}</p>
        {missing > 0 && <p className="text-xs text-amber-200">{t("noPhone", { n: missing })}</p>}
        {promisedOut > 0 && <p className="text-xs text-zinc-400">{t("promisedOut", { n: promisedOut })}</p>}
        {ready[0] && (
          <>
            <p className="text-xs text-zinc-400">{t("preview")}</p>
            <p className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-zinc-100">{fill(template, ready[0].values)}</p>
          </>
        )}
        {(template === "recordatorio" || template === "corte") && <p className="text-xs text-zinc-400">{t("linkNote")}</p>}
      </div>
      {incomplete && <p className="text-xs text-amber-200">{t("incomplete")}</p>}
      {template === "reconexion" && <p className="text-xs text-amber-200">{t("reconexionWarn")}</p>}
      {api && ready.length > 0 && (
        <div className="grid gap-2">
          <button type="button" disabled={state === "sending"} onClick={send} className={`${PRIMARY} disabled:opacity-50`}>
            {state === "sending" ? t("sending") : t("sendAll", { n: ready.length })}
          </button>
          {state === "done" && <p role="status" className="text-sm text-zinc-200">{t("sent", { ok: result.ok, bad: result.bad })}</p>}
          {state === "done" && failed.length > 0 && (
            <p className="text-xs text-amber-200">{t("failedList", { list: failed.map((id) => clientLabel(d.clients.find((c) => c.id === id) ?? ({ name: id } as Client))).join(", ") })}</p>
          )}
        </div>
      )}
      {api === false && ready.length > 0 && (
        <ul className="grid gap-2">
          {ready.map((r) => (
            <li key={r.c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 p-3">
              <span className="text-sm text-zinc-200">{clientLabel(r.c)}</span>
              <a href={whatsappHref(r.phone!, fill(template, r.values))} target="_blank" rel="noopener noreferrer" onClick={() => markReminded([r.c.id])} className={SMALL}>
                {t("open")}
              </a>
            </li>
          ))}
        </ul>
      )}
      <details className="rounded-2xl border border-white/10 p-4">
        <summary className="cursor-pointer py-2.5 text-sm font-medium text-foreground">{t("setup.title")}</summary>
        <div className="mt-3 grid gap-4">
          <ol className="grid list-decimal gap-1.5 pl-5 text-sm leading-relaxed text-zinc-300">
            {(t.raw("setup.steps") as string[]).map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <ul className="grid gap-3">
            {TEMPLATE_IDS.map((id) => (
              <li key={id} className="grid gap-1 rounded-xl border border-white/10 p-3">
                <p className="font-mono text-xs text-zinc-200">{TEMPLATES[id].name}</p>
                <p className="text-sm text-zinc-300">{TEMPLATES[id].body}</p>
                <p className="text-xs text-zinc-400">{t("setup.variables", { list: TEMPLATES[id].params.map((p, i) => `{{${i + 1}}} ${p}`).join(" · ") })}</p>
              </li>
            ))}
          </ul>
        </div>
      </details>
    </div>
  )
}
