"use client"

import { useEffect, useId, useState } from "react"
import { CopyButton } from "@/components/mikrotik/CopyButton"
import { TextField } from "@/components/mikrotik/TextField"
import { ConfirmRemove } from "@/components/sites/ConfirmRemove"
import { generatePassword, type SlotView } from "@/lib/managed/secrets"
import { ITEM, NOTE, SMALL, when, type T } from "./ui"

const SHOW_MS = 30000
type Shown = { user: string; pass: string; extra: string }
type Form = { label: string; user: string; pass: string; extra: string; reason: string }
const EMPTY: Form = { label: "", user: "", pass: "", extra: "", reason: "" }

/**
 * The logins of one device, carrier or Wi-Fi (owner, 2026-12-05: "just the admins, readable on screen after pressing a
 * show password button"). Everyone sees which logins exist; only admins reveal (30 s, then hidden), add, change or
 * retire them. A revealed value lives only in this component's memory: never stored, never logged.
 */
export function CredentialSlot({ t, siteId, slotId, slots, canReveal, reload }: { t: T; siteId: string; slotId: string; slots: SlotView[]; canReveal: boolean; reload: () => void }) {
  const mine = slots.filter((x) => x.slotId === slotId)
  const current = mine.filter((x) => !x.retired)
  const old = mine.filter((x) => x.retired)
  const [form, setForm] = useState<{ mode: "add" | "change"; id: string } | null>(null)
  const [msg, setMsg] = useState("")
  return (
    <div className="grid gap-2">
      <h4 className="text-xs font-medium tracking-wide text-zinc-300 uppercase">{t("creds.title")}</h4>
      {current.length === 0 && <p className={NOTE}>{t("creds.none")}</p>}
      {current.map((c) => (
        <div key={c.id} className={ITEM}>
          <Secret t={t} siteId={siteId} v={c} canReveal={canReveal} />
          {canReveal && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={SMALL} onClick={() => setForm({ mode: "change", id: c.id })}>
                {t("creds.change")}
              </button>
              <ConfirmRemove
                label={t("creds.retire")}
                question={t("creds.retireQuestion")}
                onRemove={() => void post(siteId, { action: "retire", id: c.id }).then((e) => (e ? setMsg(t("creds.saveError", { error: e })) : reload()))}
              />
            </div>
          )}
        </div>
      ))}
      {old.length > 0 && (
        <details className="grid gap-1">
          <summary className="cursor-pointer text-xs text-zinc-400">{t("creds.history", { n: old.length })}</summary>
          {old.map((c) => (
            <div key={c.id} className={ITEM}>
              <Secret t={t} siteId={siteId} v={c} canReveal={canReveal} />
            </div>
          ))}
        </details>
      )}
      {canReveal ? (
        form ? (
          <SecretForm
            t={t}
            change={form.mode === "change"}
            initialLabel={current.find((x) => x.id === form.id)?.label ?? ""}
            onCancel={() => setForm(null)}
            onSave={async (f) => {
              const e = await post(siteId, form.mode === "add" ? { action: "add", slotId, ...f } : { action: "replace", id: form.id, slotId, ...f })
              if (e) return setMsg(t("creds.saveError", { error: e }))
              setMsg(t("creds.saved"))
              setForm(null)
              reload()
            }}
          />
        ) : (
          <button type="button" className={SMALL} onClick={() => setForm({ mode: "add", id: "" })}>
            + {t("creds.add")}
          </button>
        )
      ) : (
        <p className={NOTE}>{t("creds.adminOnly")}</p>
      )}
      {msg && (
        <p role="status" className="text-xs text-zinc-300">
          {msg}
        </p>
      )}
    </div>
  )
}

async function post(siteId: string, body: Record<string, unknown>): Promise<string> {
  try {
    const r = await fetch("/api/interno/administradas/secretos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sitio: siteId, ...body }) })
    if (r.ok) return ""
    return ((await r.json().catch(() => ({}))) as { error?: string }).error ?? String(r.status)
  } catch {
    return "sin conexión"
  }
}

function Secret({ t, siteId, v, canReveal }: { t: T; siteId: string; v: SlotView; canReveal: boolean }) {
  const [shown, setShown] = useState<Shown | null>(null)
  const [error, setError] = useState(false)
  // Hidden again after 30 s, when the page is left or hidden, and when this goes away.
  useEffect(() => {
    if (!shown) return
    const id = window.setTimeout(() => setShown(null), SHOW_MS)
    const hide = () => setShown(null)
    window.addEventListener("pagehide", hide)
    document.addEventListener("visibilitychange", hide)
    return () => {
      window.clearTimeout(id)
      window.removeEventListener("pagehide", hide)
      document.removeEventListener("visibilitychange", hide)
    }
  }, [shown])
  const reveal = async () => {
    setError(false)
    try {
      const r = await fetch("/api/interno/administradas/secretos/ver", { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", body: JSON.stringify({ sitio: siteId, id: v.id }) })
      if (!r.ok) throw new Error()
      const b = (await r.json()) as Shown
      setShown({ user: b.user, pass: b.pass, extra: b.extra })
    } catch {
      setError(true)
    }
  }
  return (
    <div className="grid gap-1 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium text-zinc-100">{v.label}</span>
        <span className={NOTE}>{t("creds.by", { who: v.createdBy || "—", when: when(v.createdAt) })}</span>
      </div>
      {v.reason && <p className="text-xs text-zinc-400">{v.reason}</p>}
      {shown ? (
        <div className="grid gap-1">
          {shown.user && <Value label={t("creds.userLabel")} value={shown.user} t={t} />}
          <Value label={t("creds.passLabel")} value={shown.pass} t={t} />
          {shown.extra && <Value label={t("creds.extraLabel")} value={shown.extra} t={t} />}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={SMALL} onClick={() => setShown(null)}>
              {t("creds.hide")}
            </button>
            <span className={NOTE}>{t("creds.showing")}</span>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-zinc-300" aria-hidden="true">
            {v.hasUser ? `${t("creds.user")} · ` : ""}••••••••
          </span>
          {canReveal && (
            <button type="button" className={SMALL} onClick={() => void reveal()}>
              {t("creds.show")}
            </button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-200">
          {t("creds.revealError")}
        </p>
      )}
    </div>
  )
}

function Value({ t, label, value }: { t: T; label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-24 text-xs text-zinc-400">{label}</span>
      <code className="rounded bg-zinc-900 px-2 py-1 font-mono text-sm break-all text-zinc-100">{value}</code>
      <CopyButton text={value} label={t("sheet.copy")} done={t("sheet.copied")} />
    </div>
  )
}

function SecretForm({ t, change, initialLabel, onCancel, onSave }: { t: T; change: boolean; initialLabel: string; onCancel: () => void; onSave: (f: Form) => Promise<void> }) {
  const [f, setF] = useState<Form>({ ...EMPTY, label: initialLabel })
  const [busy, setBusy] = useState(false)
  const id = useId()
  const ok = f.label.trim() && f.pass && (!change || f.reason.trim())
  return (
    <form
      aria-labelledby={id}
      className="grid gap-2 rounded-lg border border-white/15 p-3"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!ok || busy) return
        setBusy(true)
        await onSave({ ...f, label: f.label.trim(), reason: f.reason.trim() })
        setBusy(false)
      }}
    >
      <p id={id} className="text-sm text-zinc-200">
        {change ? t("creds.change") : t("creds.add")}
      </p>
      <TextField label={t("creds.label")} hint={t("creds.labelPlaceholder")} value={f.label} onChange={(label) => setF({ ...f, label: label.slice(0, 60) })} />
      <TextField label={t("creds.userLabel")} value={f.user} onChange={(user) => setF({ ...f, user: user.slice(0, 200) })} />
      <TextField label={t("creds.passLabel")} value={f.pass} onChange={(pass) => setF({ ...f, pass: pass.slice(0, 500) })} />
      <button type="button" className={SMALL} onClick={() => setF({ ...f, pass: generatePassword(20) })}>
        {t("creds.generate")}
      </button>
      <TextField label={t("creds.extraLabel")} value={f.extra} onChange={(extra) => setF({ ...f, extra: extra.slice(0, 2000) })} />
      {change && <TextField label={t("creds.reason")} value={f.reason} onChange={(reason) => setF({ ...f, reason: reason.slice(0, 300) })} />}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={!ok || busy} className={SMALL}>
          {t("creds.save")}
        </button>
        <button type="button" className={SMALL} onClick={onCancel}>
          {t("creds.cancel")}
        </button>
      </div>
    </form>
  )
}
