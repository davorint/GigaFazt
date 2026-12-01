"use client"

import { useEffect, useState } from "react"
import { useTranslations } from "next-intl"
import { TextField } from "@/components/mikrotik/TextField"
import { DEFAULT_LIMITS, type Limits } from "@/lib/installs/reading"
import { fetchMe } from "@/lib/team/me-client"
import { BTN } from "./InstallsApp"

/** The light limits a reading is judged by (admins change them; everyone sees them). */
export function LimitsPanel() {
  const t = useTranslations("instalaciones.limits")
  const [limits, setLimits] = useState<Limits>(DEFAULT_LIMITS)
  const [draft, setDraft] = useState({ min: String(DEFAULT_LIMITS.min), max: String(DEFAULT_LIMITS.max), tolerance: String(DEFAULT_LIMITS.tolerance) })
  const [admin, setAdmin] = useState(false)
  const [msg, setMsg] = useState("")
  const show = (l: Limits) => {
    setLimits(l)
    setDraft({ min: String(l.min), max: String(l.max), tolerance: String(l.tolerance) })
  }
  useEffect(() => {
    void fetchMe().then((m) => setAdmin(!!m.access?.admin || !!m.member?.admin))
    fetch("/api/interno/instalaciones/lecturas?limites=1", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { limits?: Limits }).limits : undefined))
      .then((l) => l && show(l))
      .catch(() => undefined)
  }, [])
  const save = async () => {
    const n = (v: string) => (v.trim() ? Number(v.trim().replace("−", "-").replace(",", ".")) : NaN)
    const body = { min: n(draft.min), max: n(draft.max), tolerance: n(draft.tolerance) }
    // The same ranges as the server (lib/installs/reading.ts decodeLimits): minimum −40…0, maximum −30…+10 dBm.
    if (![body.min, body.max, body.tolerance].every(Number.isFinite) || body.min < -40 || body.min > 0 || body.max < -30 || body.max > 10 || body.min >= body.max || body.tolerance < 0 || body.tolerance > 10) return setMsg(t("bad"))
    const r = await fetch("/api/interno/instalaciones/lecturas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
    const b = r?.ok ? ((await r.json()) as { limits: Limits }) : null
    if (b) {
      show(b.limits)
      setMsg(t("saved"))
    } else setMsg(t(r?.status === 403 ? "admins" : r?.status === 400 ? "bad" : "offline"))
  }
  return (
    <details className="rounded-xl border border-white/10 p-4">
      <summary className="cursor-pointer py-2 text-sm text-zinc-100">
        {t("title")} · <span className="font-mono text-xs text-zinc-400">{`${limits.min} … ${limits.max} dBm · ±${limits.tolerance} dB`}</span>
      </summary>
      <p className="mt-2 text-sm text-zinc-300">{t("intro")}</p>
      {admin ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <TextField label={`${t("min")} (dBm)`} value={draft.min} onChange={(min) => setDraft({ ...draft, min })} />
          <TextField label={`${t("max")} (dBm)`} value={draft.max} onChange={(max) => setDraft({ ...draft, max })} />
          <TextField label={`${t("tolerance")} (dB)`} value={draft.tolerance} onChange={(tolerance) => setDraft({ ...draft, tolerance })} />
          <button type="button" className={BTN} onClick={() => void save()}>
            {t("save")}
          </button>
        </div>
      ) : (
        <p className="mt-2 text-xs text-zinc-400">{t("admins")}</p>
      )}
      {msg && (
        <p role="status" className="mt-2 text-sm text-zinc-200">
          {msg}
        </p>
      )}
    </details>
  )
}
