"use client"

import { useId, useState } from "react"
import { useTranslations } from "next-intl"
import type { Check, Role } from "@/lib/pruebas/catalog"
import { avgRtt, healthNames, oltBoard, ontRows, opticalRx } from "@/lib/pruebas/parse"
import type { Evidence, Result } from "@/lib/pruebas/server"
import { VERDICTS, type Verdict } from "@/lib/pruebas/verdicts"
import { BTN, headers } from "./PruebasApp"

const shortTime = (iso: string) => (iso ? new Date(iso).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" }) : "")

/** What the page understood from a pasted output (lib/pruebas/parse.ts), as one line. */
function useParsed() {
  const t = useTranslations("pruebas.parsed")
  return (kind: Check["parse"], text: string): string => {
    if (!kind || !text.trim()) return ""
    if (kind === "health") {
      const n = healthNames(text)
      return n.length ? t("health", { names: n.join(", ") }) : t("healthNone")
    }
    if (kind === "rtt") {
      const v = avgRtt(text)
      return v === null ? t("rttNone") : t("rtt", { ms: v })
    }
    if (kind === "board") {
      const b = oltBoard(text)
      return b.length ? t("board", { boards: b.map((x) => `${x.slot}: ${x.board}`).join(" · ") }) : t("boardNone")
    }
    if (kind === "onts") {
      const o = ontRows(text)
      return o.length ? t("onts", { n: o.length, online: o.filter((x) => x.state === "online").length }) : t("ontsNone")
    }
    const v = opticalRx(text)
    return v === null ? t("opticalNone") : t("optical", { dbm: v })
  }
}

/** One check: what it proves, its commands, the server's evidence or a paste box, and the verdict. */
export function CheckCard({ check, device, role, last, history, evidence, onChange }: { check: Check; device: string; role: Role; last: Result | null; history: Result[]; evidence: Evidence | null; onChange: () => void }) {
  const t = useTranslations("pruebas")
  const parsed = useParsed()
  const id = useId()
  const [output, setOutput] = useState("")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState("")
  const [copied, setCopied] = useState(-1)

  const post = async (body: Record<string, unknown>) => {
    setBusy(true)
    setMsg("")
    const r = await fetch("/api/interno/pruebas", { method: "POST", headers: headers(), body: JSON.stringify({ equipo: device, rol: role, prueba: check.id, ...body }) }).catch(() => null)
    setBusy(false)
    if (!r?.ok) return setMsg(t("error"))
    setMsg(t("saved"))
    setOutput("")
    setNote("")
    onChange()
  }
  const copy = async (i: number, text: string) => {
    await navigator.clipboard?.writeText(text).catch(() => null)
    setCopied(i)
    setTimeout(() => setCopied(-1), 1500)
  }
  const tone = last?.verdict === "pasa" ? "border-emerald-400/40" : last?.verdict === "falla" ? "border-red-400/40" : "border-white/15"
  const seen = parsed(check.parse, output)

  return (
    <article aria-labelledby={`${id}-t`} className={`grid gap-3 rounded-xl border p-4 ${tone}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`${id}-t`} className="text-base font-medium text-foreground">
          {t(`checks.${check.id}.title`)}
        </h2>
        <span className="font-mono text-xs text-zinc-300">{t(`how.${check.how}`)}</span>
      </div>
      <p className="text-sm leading-relaxed text-zinc-300">{t(`checks.${check.id}.what`)}</p>
      <p className="text-sm leading-relaxed text-zinc-200">{t(`checks.${check.id}.steps`)}</p>
      {check.commands.length > 0 && (
        <div className="grid gap-2">
          <p className="font-mono text-xs text-zinc-300">{t("commands")}</p>
          {check.commands.map((c, i) => (
            <div key={c} className="flex items-center gap-2">
              <code className="min-w-0 flex-1 rounded-md bg-white/[0.04] px-2 py-1.5 font-mono text-xs break-all text-zinc-100">{c}</code>
              <button type="button" className={BTN} onClick={() => void copy(i, c)} aria-label={`${t("copy")}: ${c}`}>
                {copied === i ? t("copied") : t("copy")}
              </button>
            </div>
          ))}
        </div>
      )}
      {evidence && (
        <p className="text-sm text-zinc-200">
          <span className={evidence.ok === true ? "text-emerald-300" : evidence.ok === false ? "text-red-300" : "text-zinc-300"}>{t(`evidence.${evidence.ok === true ? "ok" : evidence.ok === false ? "bad" : "unknown"}`)}</span>
          <span className="font-mono text-xs text-zinc-300">
            {" "}
            · {evidence.detail}
            {evidence.at ? ` · ${shortTime(evidence.at)}` : ""}
          </span>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {check.how === "auto" && (
          <button type="button" className={BTN} onClick={onChange} disabled={busy}>
            {t("check")}
          </button>
        )}
        {check.how === "run" && (
          <button type="button" className={BTN} onClick={() => void post({ action: "run" })} disabled={busy}>
            {busy ? t("running") : t("run")}
          </button>
        )}
      </div>
      <label className="grid gap-1.5 text-xs text-zinc-300">
        <span className="font-mono">{t("paste")}</span>
        <textarea value={output} onChange={(e) => setOutput(e.target.value)} rows={check.how === "paste" ? 5 : 2} maxLength={20000} className="rounded-md border border-input bg-white/[0.03] p-2 font-mono text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50" />
        {check.how === "paste" && <span className="text-zinc-400">{t("pasteHint")}</span>}
      </label>
      {seen && <p className="text-sm text-zinc-200">{seen}</p>}
      <label className="grid gap-1.5 text-xs text-zinc-300">
        <span className="font-mono">{t("note")}</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="h-11 rounded-md border border-input bg-white/[0.03] px-2.5 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm" />
      </label>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t(`checks.${check.id}.title`)}>
        {VERDICTS.map((v: Verdict) => (
          <button key={v} type="button" className={BTN} disabled={busy} onClick={() => void post({ action: "save", veredicto: v, salida: output, nota: note })}>
            {t(`verdict.${v}`)}
          </button>
        ))}
      </div>
      {msg && (
        <p role="status" className="text-sm text-zinc-200">
          {msg}
        </p>
      )}
      <p className="font-mono text-xs text-zinc-300">{last ? t("last", { verdict: t(`verdict.${last.verdict}`), when: shortTime(last.at), by: last.by || "—" }) : t("never")}</p>
      {history.length > 1 && (
        <details className="text-xs text-zinc-300">
          <summary className="cursor-pointer">{t("history")}</summary>
          <ul className="mt-2 grid gap-1">
            {history.slice(1, 20).map((h) => (
              <li key={h.id} className="font-mono">
                {shortTime(h.at)} · {t(`verdict.${h.verdict}`)} · {h.by || "—"}
                {h.note ? ` · ${h.note}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  )
}
