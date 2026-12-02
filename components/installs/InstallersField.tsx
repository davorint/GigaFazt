"use client"

import { useEffect, useId, useState } from "react"
import { useTranslations } from "next-intl"
import { assignedTo } from "@/lib/installs/model"

/** The active técnico accounts' names (the people jobs are assigned to); [] when they can't be read. */
function useTechnicians(): string[] {
  const [names, setNames] = useState<string[]>([])
  useEffect(() => {
    let live = true
    fetch("/api/interno/equipo", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { members?: { name: string; role: string; active: boolean; admin: boolean }[] }).members ?? [] : []))
      .then((m) => live && setNames(m.filter((x) => x.active && !x.admin && x.role === "tecnico").map((x) => x.name).sort((a, b) => a.localeCompare(b, "es"))))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  return names
}

/**
 * Who installs a job (owner 2026-12-01: admins assign, the técnico sees only the jobs with their name): the técnico
 * accounts to tap, names typed by hand (comma separated), and a warning for a name no técnico has (they wouldn't see it).
 */
export function InstallersField({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const t = useTranslations("instalaciones.form")
  const id = useId()
  const techs = useTechnicians()
  const [text, setText] = useState(value.join(", "))
  const set = (list: string[]) => {
    const clean = [...new Set(list.map((x) => x.trim()).filter(Boolean))].slice(0, 10)
    setText(clean.join(", "))
    onChange(clean)
  }
  const unknown = techs.length ? value.filter((v) => !techs.some((n) => assignedTo({ installers: [v] }, n))) : []
  return (
    <div className="grid content-start gap-1.5 sm:col-span-2">
      <label htmlFor={id} className="font-mono text-xs text-zinc-300">
        {t("installers")}
      </label>
      <input
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => set(text.split(","))}
        aria-describedby={`${id}-hint`}
        className="h-10 rounded-md border border-input bg-white/[0.03] px-2.5 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
      />
      {techs.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("installersPick")}>
          {techs.map((n) => {
            const on = value.some((v) => assignedTo({ installers: [v] }, n))
            return (
              <button
                key={n}
                type="button"
                aria-pressed={on}
                onClick={() => set(on ? value.filter((v) => !assignedTo({ installers: [v] }, n)) : [...value, n])}
                className="inline-flex min-h-9 items-center rounded-full border border-white/15 px-3 text-xs text-zinc-100 hover:bg-white/5 aria-pressed:bg-white aria-pressed:text-black focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {n}
              </button>
            )
          })}
        </div>
      )}
      <p id={`${id}-hint`} className="text-xs text-zinc-400">
        {t("installersHint")}
      </p>
      {unknown.length > 0 && (
        <p role="status" className="text-xs text-amber-200">
          {t("installersUnknown", { names: unknown.join(", ") })}
        </p>
      )}
    </div>
  )
}
