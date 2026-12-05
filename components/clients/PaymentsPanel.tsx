"use client"

import { useDeferredValue, useId, useMemo, useState, useSyncExternalStore } from "react"
import { useTranslations } from "next-intl"
import { NumberField } from "@/components/mikrotik/NumberField"
import { TextField } from "@/components/mikrotik/TextField"
import { DateField, GRID, PickField } from "@/components/surveys/SurveyFields"
import { localToday } from "@/lib/clients/from-lead"
import { clientLabel, type Client } from "@/lib/clients/model"
import { clientsServerSnapshot, clientsSnapshot, saveClient, subscribeClients } from "@/lib/clients/store"
import { whatsappHref } from "@/lib/contact"
import { mxn } from "@/lib/materials/catalog"
import { GRACE_DAYS, PAYMENT_METHODS, collectionStats, ledger, monthlyDue, morososLines, newPayment, paymentsCsv, type Ledger, type Payment, type PaymentMethod, type PayStatus } from "@/lib/payments/model"
import { paymentsStore } from "@/lib/payments/store"
import { siteLabel } from "@/lib/sites/model"
import { sitesServerSnapshot, sitesSnapshot, subscribeSites } from "@/lib/sites/store"
import { readState } from "@/lib/sync/state"
import { adjustmentsStore } from "@/lib/adjustments/store"
import { AdjustmentsPanel } from "./AdjustmentsPanel"

type T = ReturnType<typeof useTranslations>
const SMALL = "inline-flex min-h-9 w-fit items-center rounded-full border border-white/15 px-3 text-xs text-zinc-100 hover:bg-white/5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const DANGER = "inline-flex min-h-9 w-fit items-center rounded-full border border-red-400/30 px-3 text-xs text-red-200 hover:bg-red-400/10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const PRIMARY = "h-11 w-fit rounded-full bg-white px-5 text-sm font-medium text-zinc-950 hover:bg-zinc-200 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const TONE: Record<PayStatus, string> = {
  atrasado: "border-red-400/40 text-red-200",
  "por-vencer": "border-amber-400/40 text-amber-200",
  "al-corriente": "border-emerald-400/30 text-emerald-200",
  "sin-cobro": "border-white/15 text-zinc-400",
}
/** Rows drawn at a time. */
const PAGE = 100
const BY_NAME = new Intl.Collator("es")
const RANK: Record<PayStatus, number> = { atrasado: 0, "por-vencer": 1, "al-corriente": 2, "sin-cobro": 3 }
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

/** "noviembre 2026" from "2026-11". */
export function monthName(m: string) {
  if (!m) return ""
  const [y, mo] = m.split("-").map(Number)
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString("es-MX", { month: "long", year: "numeric", timeZone: "UTC" })
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

/** One line about where the client stands: owed, months late, covered until. */
export function ledgerLine(t: T, l: Ledger) {
  const paused = l.paused.length ? t("pay.paused", { n: l.paused.length, months: l.paused.map(monthName).join(", ") }) : ""
  if (l.status === "sin-cobro") return [t("pay.noCharge"), paused].filter(Boolean).join(" · ")
  const parts = [t("pay.monthly", { amount: mxn(l.monthly) })]
  if (l.owed > 0) parts.push(t("pay.owed", { amount: mxn(l.owed) }))
  if (l.lateMonths.length) parts.push(t("pay.lateMonths", { n: l.lateMonths.length }))
  parts.push(l.coveredUntil ? t("pay.covered", { month: monthName(l.coveredUntil) }) : t("pay.notCovered", { month: monthName(l.start) }))
  if (paused) parts.push(paused)
  return parts.join(" · ")
}

/** The client's WhatsApp as wa.me digits (10 digits get Mexico's 52), "" without a phone. */
const waOf = (c: Client) => {
  const d = (c.whatsapp || c.phone).replace(/\D/g, "")
  return d.length === 10 ? `52${d}` : d
}

/** A promise to pay still ahead (or today). */
export const promiseActive = (c: Pick<Client, "promiseDate">, today: string) => !!c.promiseDate && c.promiseDate >= today

/** "Promete pagar el …" / "Promesa vencida (…)" / "Recordado el …", for the list. */
function followUp(t: T, c: Client, today: string): { text: string; tone: string } | null {
  if (c.promiseDate) return promiseActive(c, today) ? { text: t("pay.promise.active", { date: c.promiseDate }), tone: "text-amber-200" } : { text: t("pay.promise.broken", { date: c.promiseDate }), tone: "text-red-300" }
  if (c.remindedAt) return { text: t("pay.reminded", { date: c.remindedAt }), tone: "text-zinc-400" }
  return null
}

/** Marks a reminder as sent today (so the walk-through and the list say so). */
const markReminded = (c: Client) => saveClient({ ...c, remindedAt: localToday(), updatedAt: new Date().toISOString() })

/** Any active or suspended service without a monthly price (it isn't charged until it has one). */
const hasUnpriced = (c: Client) => c.services.some((s) => s.status !== "cancelado" && s.monthly === null)

/** Records a payment for one client: amount (what it owes, or a month), date, method, reference. */
export function PaymentForm({ t, client, l, onDone }: { t: T; client: Client; l: Ledger; onDone: (msg: string) => void }) {
  const [amount, setAmount] = useState<number | null>(l.owed > 0 ? Math.round(l.owed * 100) / 100 : l.nextCharge || null)
  const [date, setDate] = useState(localToday())
  const [method, setMethod] = useState<PaymentMethod>(PAYMENT_METHODS.includes(client.payMethod as PaymentMethod) ? (client.payMethod as PaymentMethod) : "efectivo")
  const [reference, setReference] = useState("")
  const [notes, setNotes] = useState("")
  const [error, setError] = useState("")
  const save = () => {
    if (!amount || amount <= 0) return setError(t("pay.form.needAmount"))
    if (!date) return setError(t("pay.form.needDate"))
    // A payment is money already received: a date ahead (a mistyped year) would land it in the wrong month's figures.
    if (date > localToday()) return setError(t("pay.form.futureDate"))
    const p = newPayment({ clientId: client.id, amount, date, method, reference: reference.trim(), notes: notes.trim(), by: readState().name })
    paymentsStore.save(p)
    const after = ledger(client, [...paymentsStore.list()], localToday(), adjustmentsStore.list())
    // Paid up: the promise (and its note) is done.
    if (after.owed <= 0.005 && (client.promiseDate || client.promiseNote)) saveClient({ ...client, promiseDate: "", promiseNote: "", updatedAt: new Date().toISOString() })
    onDone(t("pay.form.saved", { amount: mxn(amount), name: clientLabel(client), covered: after.coveredUntil ? monthName(after.coveredUntil) : "—" }))
  }
  return (
    <div role="group" aria-label={t("pay.form.title", { name: clientLabel(client) })} className="grid gap-4 rounded-xl border border-white/15 p-4">
      <p className="text-sm font-medium text-foreground">{t("pay.form.title", { name: clientLabel(client) })}</p>
      <div className={GRID}>
        <NumberField label={t("pay.form.amount")} unit="MXN" optional precision={2} max={1e7} value={amount} onChange={setAmount} />
        <DateField label={t("pay.form.date")} value={date} onChange={setDate} />
        <PickField label={t("pay.form.method")} value={method} onChange={setMethod} options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`pay.methods.${m}`) }))} />
        <TextField label={t("pay.form.reference")} value={reference} onChange={setReference} />
      </div>
      <TextField label={t("pay.form.notes")} value={notes} onChange={setNotes} />
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} className={PRIMARY}>
          {t("pay.form.save")}
        </button>
        <button type="button" onClick={() => onDone("")} className={SMALL}>
          {t("pay.form.cancel")}
        </button>
      </div>
    </div>
  )
}

/** The client's WhatsApp (or phone) as wa.me digits: 10 digits get Mexico's 52. "" without one. */
const waDigits = (c: Client | undefined) => {
  const d = (c?.whatsapp || c?.phone || "").replace(/\D/g, "")
  return d.length === 10 ? `52${d}` : d
}

/** The receipt of a payment as text (WhatsApp or copied): folio, client, date, amount with IVA, method, reference, where the client stands now. */
export function receiptText(t: T, p: Payment, c: Client | undefined, l: Ledger | null) {
  return [
    t("pay.receipt.title"),
    t("pay.receipt.folio", { folio: p.id.replace(/[^a-z0-9]/gi, "").slice(0, 8).toUpperCase() }),
    c && t("pay.receipt.client", { name: clientLabel(c) }),
    t("pay.receipt.date", { date: p.date }),
    t("pay.receipt.amount", { amount: mxn(p.amount) }),
    t("pay.receipt.method", { method: t(`pay.methods.${p.method}`) }),
    p.reference && t("pay.receipt.reference", { ref: p.reference }),
    l?.coveredUntil && t("pay.receipt.covered", { month: monthName(l.coveredUntil) }),
    l && l.owed > 0 && t("pay.receipt.owed", { amount: mxn(l.owed) }),
    t("pay.receipt.thanks"),
  ]
    .filter(Boolean)
    .join("\n")
}

/** The payments of one client, newest first, each removable. */
function PaymentList({ t, clientId, limit = 12 }: { t: T; clientId?: string; limit?: number }) {
  const payments = useSyncExternalStore(paymentsStore.subscribe, paymentsStore.snapshot, paymentsStore.serverSnapshot).list
  const adjustments = useSyncExternalStore(adjustmentsStore.subscribe, adjustmentsStore.snapshot, adjustmentsStore.serverSnapshot).list
  const clients = useSyncExternalStore(subscribeClients, clientsSnapshot, clientsServerSnapshot).list
  const [copied, setCopied] = useState("")
  const mine = payments.filter((p) => !clientId || p.clientId === clientId).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  if (!mine.length) return <p className="text-sm text-zinc-400">{t("pay.history.none")}</p>
  return (
    <ul className="grid gap-2">
      {mine.slice(0, limit).map((p) => {
        const c = clients.find((x) => x.id === p.clientId)
        return (
          <li key={p.id} className="grid gap-1 rounded-lg border border-white/10 p-3 text-sm">
            <span className="flex flex-wrap justify-between gap-2">
              <span className="text-zinc-100">
                {mxn(p.amount)} · {t(`pay.methods.${p.method}`)}
                {!clientId && ` · ${c ? clientLabel(c) : t("pay.history.unknownClient")}`}
              </span>
              <span className="font-mono text-xs text-zinc-400">{p.date}</span>
            </span>
            {(p.reference || p.notes || p.by) && <span className="text-xs text-zinc-300">{[p.reference && t("pay.history.ref", { ref: p.reference }), p.notes, p.by && t("pay.history.by", { by: p.by })].filter(Boolean).join(" · ")}</span>}
            <span className="flex flex-wrap gap-2">
              {(() => {
                const text = () => receiptText(t, p, c, c ? ledger(c, payments, localToday(), adjustments) : null)
                const wa = waDigits(c)
                return (
                  <>
                    {wa && (
                      <a href={whatsappHref(wa, text())} target="_blank" rel="noopener noreferrer" className={SMALL}>
                        {t("pay.history.receiptWa")}
                      </a>
                    )}
                    <button type="button" onClick={() => void navigator.clipboard?.writeText(text()).then(() => setCopied(p.id)).catch(() => undefined)} className={SMALL}>
                      {copied === p.id ? t("pay.history.receiptCopied") : t("pay.history.receiptCopy")}
                    </button>
                  </>
                )
              })()}
              <button type="button" onClick={() => window.confirm(t("pay.history.confirmRemove", { amount: mxn(p.amount), date: p.date })) && paymentsStore.remove(p.id)} className={DANGER}>
                {t("pay.history.remove")}
              </button>
            </span>
          </li>
        )
      })}
      {mine.length > limit && <li className="text-xs text-zinc-400">{t("pay.history.more", { n: mine.length - limit })}</li>}
    </ul>
  )
}

/** Inside a client's page: where it stands, "Cobrar desde", record a payment, its payments. */
export function ClientBilling({ t, c, onChange }: { t: T; c: Client; onChange: (p: Partial<Client>) => void }) {
  const payments = useSyncExternalStore(paymentsStore.subscribe, paymentsStore.snapshot, paymentsStore.serverSnapshot).list
  const adjustments = useSyncExternalStore(adjustmentsStore.subscribe, adjustmentsStore.snapshot, adjustmentsStore.serverSnapshot).list
  const [form, setForm] = useState(false)
  const [msg, setMsg] = useState("")
  const id = useId()
  const l = ledger(c, payments, localToday(), adjustments)
  return (
    <div className="grid gap-3">
      <p className="flex flex-wrap items-center gap-2 text-sm text-zinc-100">
        <span className={`rounded-full border px-2 py-0.5 text-xs ${TONE[l.status]}`}>{t(`pay.statuses.${l.status}`)}</span>
        {ledgerLine(t, l)}
      </p>
      <div className="grid content-start gap-1.5 sm:max-w-xs">
        <label htmlFor={id} className="font-mono text-xs text-zinc-300">
          {t("pay.from")}
        </label>
        <input
          id={id}
          type="month"
          value={c.billingFrom}
          onChange={(e) => onChange({ billingFrom: e.target.value })}
          className="h-10 rounded-md border border-input bg-white/[0.03] px-2.5 font-mono text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm [color-scheme:dark]"
        />
        <p className="text-xs text-zinc-400">{t("pay.fromHint")}</p>
      </div>
      <div className={GRID}>
        <DateField label={t("pay.promise.date")} value={c.promiseDate} onChange={(promiseDate) => onChange({ promiseDate })} />
        <TextField label={t("pay.promise.note")} value={c.promiseNote} onChange={(v) => onChange({ promiseNote: v.slice(0, 300) })} hint={c.remindedAt ? t("pay.reminded", { date: c.remindedAt }) : t("pay.promise.hint")} />
      </div>
      {msg && (
        <p role="status" className="text-sm text-emerald-300">
          {msg}
        </p>
      )}
      {form ? (
        <PaymentForm
          t={t}
          client={c}
          l={l}
          onDone={(m) => {
            setForm(false)
            setMsg(m)
          }}
        />
      ) : (
        <button type="button" onClick={() => (setMsg(""), setForm(true))} className={SMALL}>
          {t("pay.record")}
        </button>
      )}
      <AdjustmentsPanel c={c} all={adjustments} monthly={l.monthly} />
      <PaymentList t={t} clientId={c.id} limit={6} />
    </div>
  )
}

/** The promise or the last reminder under a client in the list. */
function FollowUp({ t, c, today }: { t: T; c: Client; today: string }) {
  const f = followUp(t, c, today)
  if (!f) return null
  return <span className={`text-xs ${f.tone}`}>{f.text + (c.promiseNote ? ` · ${c.promiseNote}` : "")}</span>
}

/**
 * "Recordar a los atrasados": one late client at a time, with the WhatsApp reminder ready; opening it marks the client
 * as reminded today and moves on. The list is fixed when it starts, so it never jumps.
 */
function ReminderWalk({ t, ids, rows, onClose }: { t: T; ids: string[]; rows: { c: Client; l: Ledger }[]; onClose: () => void }) {
  const [i, setI] = useState(0)
  const cur = rows.find((r) => r.c.id === ids[i])
  const next = () => (i + 1 < ids.length ? setI(i + 1) : onClose())
  if (!cur) return null
  const { c, l } = cur
  return (
    <section aria-label={t("pay.walk.title")} className="grid gap-3 rounded-xl border border-red-400/30 p-4">
      <p className="font-mono text-xs text-zinc-400">{t("pay.walk.progress", { i: i + 1, n: ids.length })}</p>
      <p className="text-base text-zinc-100">{clientLabel(c)}</p>
      <p className="text-sm text-zinc-300">{ledgerLine(t, l)}</p>
      <div className="flex flex-wrap gap-2">
        <a
          href={whatsappHref(waOf(c), t("pay.waText", { name: c.name.trim() || "", amount: mxn(l.owed) }))}
          onClick={() => {
            markReminded(c)
            next()
          }}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 w-fit items-center rounded-full bg-white px-4 text-sm font-medium text-zinc-950 hover:bg-zinc-200 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {t("pay.walk.send")}
        </a>
        <button type="button" onClick={next} className={SMALL}>
          {t("pay.walk.skip")}
        </button>
        <button type="button" onClick={onClose} className={SMALL}>
          {t("pay.walk.stop")}
        </button>
      </div>
    </section>
  )
}

/** Clientes → Cobranza: this month's totals, who is late, recording payments, and the list for the MikroTik. */
export function PaymentsPanel({ onClient }: { onClient: (id: string) => void }) {
  const t = useTranslations("clientes")
  const clients = useSyncExternalStore(subscribeClients, clientsSnapshot, clientsServerSnapshot)
  const payments = useSyncExternalStore(paymentsStore.subscribe, paymentsStore.snapshot, paymentsStore.serverSnapshot).list
  const adjustments = useSyncExternalStore(adjustmentsStore.subscribe, adjustmentsStore.snapshot, adjustmentsStore.serverSnapshot).list
  const sites = useSyncExternalStore(subscribeSites, sitesSnapshot, sitesServerSnapshot).list
  const [filter, setFilter] = useState<PayStatus | "" | "cobro" | "sinprecio">("cobro")
  const [site, setSite] = useState("")
  const [q, setQ] = useState("")
  const [form, setForm] = useState<string | null>(null)
  const [msg, setMsg] = useState("")
  const [copied, setCopied] = useState("")
  const [walk, setWalk] = useState<string[] | null>(null)
  // The list follows the search a beat behind the typing (the field never waits for a thousand rows).
  const query = useDeferredValue(q)
  const [page, setPage] = useState({ sig: "", n: PAGE })
  const list = clients.list
  // Read only in the browser (the list renders after loading; never while prerendered).
  const today = clients.loaded ? localToday() : ""
  // Every client's standing, sorted once per change of the records or the day (not on each keystroke of the search):
  // with a thousand clients this was most of a second per key on a phone (review 2026-12-01).
  const standing = useMemo(() => {
    if (!today) return { all: [], st: null, morosos: "" }
    const all = list
      .map((c) => ({ c, l: ledger(c, payments, today, adjustments), text: fold([c.name, c.phone, c.whatsapp, c.building, c.tower, c.apartment, ...c.services.map((s) => s.pppoeUser)].join(" ")) }))
      .sort((a, b) => RANK[a.l.status] - RANK[b.l.status] || b.l.owed - a.l.owed || BY_NAME.compare(clientLabel(a.c), clientLabel(b.c)))
    return { all, st: collectionStats(list, payments, today, adjustments), morosos: morososLines(list, payments, today, adjustments) }
  }, [list, payments, adjustments, today])
  const needle = fold(query.trim())
  const rows = useMemo(() => standing.all.filter(({ c, l, text }) => (filter === "" ? true : filter === "cobro" ? l.status !== "sin-cobro" : filter === "sinprecio" ? hasUnpriced(c) : l.status === filter) && (!site || c.siteId === site) && (!needle || text.includes(needle))), [standing, filter, site, needle])
  // A hundred at a time (a phone drew 300 rows on every keystroke).
  const sig = [query, filter, site].join("|")
  const limit = page.sig === sig ? page.n : PAGE
  // The rows are drawn again only when they change, not on each keystroke while the list waits for the search.
  const drawn = useMemo(
    () =>
      rows.slice(0, limit).map(({ c, l }) => {
        const phone = c.whatsapp || c.phone
        return (
          <li key={c.id} className={`grid gap-2 rounded-xl border p-3 ${l.status === "atrasado" ? "border-red-400/30" : "border-white/10"}`}>
            <span className="flex flex-wrap items-start justify-between gap-2">
              <span className="text-sm text-zinc-100">{clientLabel(c)}</span>
              <span className={`rounded-full border px-2 py-0.5 text-xs ${TONE[l.status]}`}>{t(`pay.statuses.${l.status}`)}</span>
            </span>
            <span className="text-xs text-zinc-300">{ledgerLine(t, l)}</span>
            {l.owed > 0 && <FollowUp t={t} c={c} today={today} />}
            {form === c.id ? (
              <PaymentForm
                t={t}
                client={c}
                l={l}
                onDone={(m) => {
                  setForm(null)
                  setMsg(m)
                }}
              />
            ) : (
              <span className="flex flex-wrap gap-2">
                {monthlyDue(c) > 0 && (
                  <button type="button" onClick={() => (setMsg(""), setForm(c.id))} className={SMALL}>
                    {t("pay.record")}
                  </button>
                )}
                {phone && l.owed > 0 && (
                  <a href={whatsappHref(waOf(c), t("pay.waText", { name: c.name.trim() || "", amount: mxn(l.owed) }))} onClick={() => markReminded(c)} target="_blank" rel="noopener noreferrer" className={SMALL}>
                    {t("pay.remind")}
                  </a>
                )}
                <button type="button" onClick={() => onClient(c.id)} className={SMALL}>
                  {t("pay.open")}
                </button>
              </span>
            )}
          </li>
        )
      }),
    [rows, limit, form, t, today, onClient]
  )
  if (!clients.loaded || !standing.st) return null
  const st = standing.st
  const unpriced = list.filter(hasUnpriced).length
  // The reminders to send today: late clients with a phone, not reminded today and without a promise still ahead.
  const toRemind = rows.filter(({ c, l }) => l.status === "atrasado" && waOf(c) && c.remindedAt !== today && !promiseActive(c, today)).map(({ c }) => c.id)
  const morosos = standing.morosos
  const copyMorosos = async () => {
    try {
      await navigator.clipboard.writeText(morosos)
      setCopied(t("pay.morosos.copied", { n: morosos.split("\n").length }))
    } catch {
      setCopied(t("pay.morosos.copyFailed"))
    }
  }
  const nameOf = (id: string) => {
    const c = list.find((x) => x.id === id)
    return c ? clientLabel(c) : ""
  }
  return (
    <div className="grid gap-5">
      <p className="text-sm text-zinc-300">{t("pay.intro", { grace: GRACE_DAYS })}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label={t("pay.tiles.expected")} value={mxn(st.expected)} />
        <Tile label={t("pay.tiles.collected")} value={mxn(st.collected)} sub={t("pay.tiles.payments", { n: st.payments })} />
        <Tile label={t("pay.tiles.late")} value={String(st.late)} sub={st.late ? mxn(st.lateAmount) : undefined} />
        <Tile label={t("pay.tiles.soon")} value={String(st.soon)} />
      </div>
      {unpriced > 0 && <p className="text-sm text-amber-200">{t("pay.unpriced", { n: unpriced })}</p>}
      {msg && (
        <p role="status" className="text-sm text-emerald-300">
          {msg}
        </p>
      )}

      <div className="grid items-start gap-3 sm:grid-cols-3">
        <PickField
          label={t("pay.filter")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "cobro", label: t("pay.filters.cobro") },
            { value: "atrasado", label: t("pay.statuses.atrasado") },
            { value: "por-vencer", label: t("pay.statuses.por-vencer") },
            { value: "al-corriente", label: t("pay.statuses.al-corriente") },
            { value: "sin-cobro", label: t("pay.statuses.sin-cobro") },
            { value: "sinprecio", label: t("pay.filters.unpriced") },
            { value: "", label: t("pay.filters.all") },
          ]}
        />
        <PickField label={t("pay.site")} value={site} onChange={setSite} options={[{ value: "", label: t("pay.allSites") }, ...sites.map((s) => ({ value: s.id, label: siteLabel(s) }))]} />
        <TextField label={t("pay.search")} value={q} onChange={setQ} />
      </div>

      {walk ? (
        <ReminderWalk t={t} ids={walk} rows={rows} onClose={() => setWalk(null)} />
      ) : (
        toRemind.length > 0 && (
          <button type="button" onClick={() => setWalk(toRemind)} className={SMALL}>
            {t("pay.walk.start", { n: toRemind.length })}
          </button>
        )
      )}
      <p className="text-sm text-zinc-400" aria-live="polite">
        {t("pay.count", { n: rows.length })}
      </p>
      <ul className="grid gap-2">
        {drawn}
      </ul>
      {rows.length > limit && (
        <button type="button" onClick={() => setPage({ sig, n: limit + PAGE })} className={SMALL}>
          {t("list.showMore", { n: Math.min(PAGE, rows.length - limit), left: rows.length - limit })}
        </button>
      )}

      <section aria-labelledby="pay-morosos" className="grid gap-2 rounded-xl border border-white/10 p-4">
        <h3 id="pay-morosos" className="text-base font-medium text-foreground">
          {t("pay.morosos.title")}
        </h3>
        <p className="text-sm text-zinc-300">{t("pay.morosos.hint")}</p>
        {morosos ? (
          <>
            <pre className="max-h-48 overflow-auto rounded-md bg-black/30 p-3 font-mono text-xs text-zinc-200">{morosos}</pre>
            <button type="button" onClick={copyMorosos} className={SMALL}>
              {t("pay.morosos.copy")}
            </button>
            {copied && (
              <p role="status" className="text-xs text-zinc-300">
                {copied}
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-zinc-400">{t("pay.morosos.none")}</p>
        )}
      </section>

      <section aria-labelledby="pay-history" className="grid gap-3">
        <h3 id="pay-history" className="text-lg font-medium text-foreground">
          {t("pay.history.title")}
        </h3>
        <button type="button" onClick={() => download(`pagos-${today}.csv`, paymentsCsv(payments, nameOf, (m) => t(`pay.methods.${m}`)))} disabled={!payments.length} className={SMALL}>
          {t("pay.history.csv")}
        </button>
        <PaymentList t={t} limit={40} />
      </section>
    </div>
  )
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="grid gap-1 rounded-xl border border-white/10 p-3">
      <span className="text-xs text-zinc-400">{label}</span>
      <span className="font-mono text-lg text-zinc-100">{value}</span>
      {sub && <span className="text-xs text-zinc-400">{sub}</span>}
    </div>
  )
}
