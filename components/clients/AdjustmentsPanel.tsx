"use client"

import { useId, useState } from "react"
import { useTranslations } from "next-intl"
import { NumberField } from "@/components/mikrotik/NumberField"
import { TextField } from "@/components/mikrotik/TextField"
import { GRID, PickField } from "@/components/surveys/SurveyFields"
import { ADJ_KINDS, NO_END, adjustmentsOf, newAdjustment, outageAmount, type AdjKind, type Adjustment } from "@/lib/adjustments/model"
import { adjustmentsStore } from "@/lib/adjustments/store"
import { localToday } from "@/lib/clients/from-lead"
import type { Client } from "@/lib/clients/model"
import { mxn } from "@/lib/materials/catalog"
import { chargeFor } from "@/lib/payments/model"
import { readState } from "@/lib/sync/state"
import { useAccess } from "@/lib/team/me-client"
import { monthName } from "./PaymentsPanel"

const SMALL = "inline-flex min-h-9 w-fit items-center rounded-full border border-white/15 px-3 text-xs text-zinc-100 hover:bg-white/5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const DANGER = "inline-flex min-h-9 w-fit items-center rounded-full border border-red-400/30 px-3 text-xs text-red-200 hover:bg-red-400/10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const PRIMARY = "h-11 w-fit rounded-full bg-white px-5 text-sm font-medium text-zinc-950 hover:bg-zinc-200 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const MONTH = "h-10 rounded-md border border-input bg-white/[0.03] px-2.5 font-mono text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm [color-scheme:dark]"

type Repeat = "one" | "until" | "forever"

/** A client's Ajustes (owner, 2026-12-02): the list for everyone who can see billing, adding and removing for admins. */
export function AdjustmentsPanel({ c, all, monthly }: { c: Client; all: Adjustment[]; monthly: number }) {
  const t = useTranslations("clientes.ajustes")
  const admin = useAccess()?.admin === true
  const [adding, setAdding] = useState(false)
  const [msg, setMsg] = useState("")
  const mine = [...adjustmentsOf(all, c.id)].sort((a, b) => b.from.localeCompare(a.from) || b.createdAt.localeCompare(a.createdAt))
  const months = (a: Adjustment) => (a.to === NO_END ? t("forever", { from: monthName(a.from) }) : a.to && a.to !== a.from ? t("range", { from: monthName(a.from), to: monthName(a.to) }) : monthName(a.from))
  return (
    <section aria-labelledby={`aj-${c.id}`} className="grid gap-2 rounded-xl border border-white/10 p-3">
      <h3 id={`aj-${c.id}`} className="text-sm font-medium text-zinc-100">
        {t("title")}
      </h3>
      <p className="text-xs leading-snug text-zinc-300">{t("lead")}</p>
      {mine.length ? (
        <ul className="grid gap-2">
          {mine.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-zinc-100">
                {t("line", { months: months(a), kind: t(`kinds.${a.kind}`), days: a.days ? t("daysShort", { days: a.days }) : "", amount: `${a.kind === "cargo" ? "+" : "−"}\u2060${mxn(a.amount)}` })}
                {a.reason && <span className="text-zinc-300"> · {a.reason}</span>}
                {a.by && <span className="text-xs text-zinc-400"> · {t("by", { by: a.by })}</span>}
                {a.note && <span className="block text-xs text-zinc-400">{a.note}</span>}
              </span>
              {admin && (
                <button type="button" className={DANGER} onClick={() => window.confirm(t("confirmRemove")) && adjustmentsStore.remove(a.id)}>
                  {t("remove")}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-400">{t("none")}</p>
      )}
      {msg && (
        <p role="status" className="text-sm text-emerald-300">
          {msg}
        </p>
      )}
      {admin ? (
        adding ? (
          <AdjustmentForm
            c={c}
            monthly={monthly}
            onDone={(saved) => {
              setAdding(false)
              setMsg(saved ? t("saved") : "")
            }}
          />
        ) : (
          <button type="button" className={SMALL} onClick={() => (setMsg(""), setAdding(true))}>
            {t("add")}
          </button>
        )
      ) : (
        <p className="text-xs text-zinc-400">{t("onlyAdmins")}</p>
      )}
    </section>
  )
}

function AdjustmentForm({ c, monthly, onDone }: { c: Client; monthly: number; onDone: (saved: boolean) => void }) {
  const t = useTranslations("clientes.ajustes")
  const id = useId()
  const [kind, setKind] = useState<AdjKind>("falla")
  const [from, setFrom] = useState(localToday().slice(0, 7))
  const [repeat, setRepeat] = useState<Repeat>("one")
  const [to, setTo] = useState("")
  const [days, setDays] = useState<number | null>(null)
  const [amount, setAmount] = useState<number | null>(null)
  const [reason, setReason] = useState("")
  const [note, setNote] = useState("")
  const [error, setError] = useState("")
  // What the month costs in services: the base for an outage credit and the cap warning.
  const base = from ? chargeFor(c, from) || monthly : monthly
  const suggested = kind === "falla" && days ? outageAmount(base, days) : null
  const shown = amount ?? suggested
  const save = () => {
    if (!from) return setError(t("needMonth"))
    if (!shown || shown <= 0) return setError(t("needAmount"))
    if (!reason.trim()) return setError(t("needReason"))
    if (repeat === "until" && (!to || to < from)) return setError(t("badUntil"))
    adjustmentsStore.save(
      newAdjustment({
        clientId: c.id,
        kind,
        amount: Math.round(shown * 100) / 100,
        from,
        to: kind === "descuento" ? (repeat === "forever" ? NO_END : repeat === "until" ? to : "") : "",
        reason: reason.trim().slice(0, 120),
        note: note.trim().slice(0, 500),
        days: kind === "falla" ? days : null,
        by: readState().name,
      })
    )
    onDone(true)
  }
  return (
    <div role="group" aria-label={t("add")} className="grid gap-3 rounded-lg border border-white/15 p-3">
      <div className={GRID}>
        <PickField label={t("kind")} value={kind} onChange={(k) => (setKind(k), setAmount(null))} options={ADJ_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) }))} />
        <div className="grid content-start gap-1.5">
          <label htmlFor={`${id}-m`} className="font-mono text-xs text-zinc-300">
            {t("month")}
          </label>
          <input id={`${id}-m`} type="month" value={from} onChange={(e) => setFrom(e.target.value)} className={MONTH} />
        </div>
        {kind === "descuento" && (
          <PickField label={t("repeat")} value={repeat} onChange={setRepeat} options={(["one", "until", "forever"] as Repeat[]).map((r) => ({ value: r, label: t(`repeats.${r}`) }))} />
        )}
        {kind === "descuento" && repeat === "until" && (
          <div className="grid content-start gap-1.5">
            <label htmlFor={`${id}-u`} className="font-mono text-xs text-zinc-300">
              {t("until")}
            </label>
            <input id={`${id}-u`} type="month" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={MONTH} />
          </div>
        )}
        {kind === "falla" && <NumberField label={t("days")} unit="d" integer optional min={1} max={31} value={days} onChange={setDays} />}
        <NumberField label={t("amount")} unit="MXN" optional precision={2} max={1e6} value={shown} onChange={setAmount} />
      </div>
      {suggested !== null && amount === null && <p className="text-xs text-zinc-300">{t("suggested", { amount: mxn(suggested), days: days ?? 0, monthly: mxn(base) })}</p>}
      {kind !== "cargo" && shown !== null && base > 0 && shown > base && <p className="text-xs text-amber-200">{t("capped")}</p>}
      <TextField label={t("reason")} value={reason} onChange={(v) => setReason(v.slice(0, 120))} hint={t("reasonHint")} />
      <TextField label={t("note")} value={note} onChange={(v) => setNote(v.slice(0, 500))} />
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY} onClick={save}>
          {t("save")}
        </button>
        <button type="button" className={SMALL} onClick={() => onDone(false)}>
          {t("cancel")}
        </button>
      </div>
    </div>
  )
}
