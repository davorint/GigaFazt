"use client"

import { useState } from "react"
import { InlineField } from "@/components/interno/InlineField"
import { ConfirmRemove } from "@/components/sites/ConfirmRemove"
import { SheetBlock } from "@/components/sites/SheetBlock"
import { localToday } from "@/lib/clients/from-lead"
import { sizeLabel } from "@/lib/contracts/files"
import { newChange, type Change, type ChangeFile, type ManagedSite } from "@/lib/managed/model"
import { readState } from "@/lib/sync/state"
import { managedStore } from "@/lib/managed/store"
import { ADD, FIELDS, ITEM, NOTE, SMALL, patchItem, type T, type Up, nameHeader } from "./ui"

/** What was done on the network and why: editable by whoever wrote it and by admins. */
export function ChangesBlock({ t, s, up, isAdmin }: { t: T; s: ManagedSite; up: Up; isAdmin: boolean }) {
  const me = readState().name
  const list = [...s.changes].sort((a, b) => b.date.localeCompare(a.date))
  return (
    <SheetBlock id="cambios" title={t("changes.title")}>
      <p className="text-sm text-zinc-400">{t("changes.lead")}</p>
      <button type="button" className={ADD} onClick={() => up({ changes: [newChange({ date: localToday(), by: me }), ...s.changes] })}>
        + {t("changes.add")}
      </button>
      {list.length === 0 && <p className={NOTE}>{t("changes.none")}</p>}
      {list.map((c) => (
        <ChangeItem key={c.id} t={t} s={s} c={c} up={up} canEdit={isAdmin || !c.by || c.by === me} isAdmin={isAdmin} />
      ))}
    </SheetBlock>
  )
}

function ChangeItem({ t, s, c, up, canEdit, isAdmin }: { t: T; s: ManagedSite; c: Change; up: Up; canEdit: boolean; isAdmin: boolean }) {
  const set = (p: Partial<Change>) => up(patchItem(s, "changes", c.id, p))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const upload = async (file: File) => {
    setBusy(true)
    setError("")
    const form = new FormData()
    form.set("sitio", s.id)
    form.set("cambio", c.id)
    form.set("archivo", file)
    try {
      const r = await fetch("/api/interno/administradas/archivos", { method: "POST", headers: nameHeader(), body: form })
      const b = (await r.json()) as { file?: ChangeFile; error?: string }
      if (!r.ok || !b.file) throw new Error(b.error ?? String(r.status))
      // The upload can take a while: patch the site as it is now, not as it was when it started (review 2026-12-05).
      const now = managedStore.list().find((x) => x.id === s.id) ?? s
      const latest = now.changes.find((x) => x.id === c.id)
      if (latest) managedStore.save({ ...now, changes: now.changes.map((x) => (x.id === c.id ? { ...x, files: [...x.files, b.file!] } : x)) })
    } catch (e) {
      setError(t("changes.uploadError", { error: e instanceof Error ? e.message : "error" }))
    }
    setBusy(false)
  }
  const devices = s.devices.filter((d) => c.deviceIds.includes(d.id))
  if (!canEdit)
    return (
      <div className={ITEM}>
        <p className="text-sm text-zinc-100">
          {c.date} · {c.by} · {c.what}
        </p>
        {c.why && <p className="text-sm text-zinc-300">{c.why}</p>}
        {(c.before || c.after) && <p className="text-xs whitespace-pre-line text-zinc-400">{[c.before, c.after].filter(Boolean).join(" → ")}</p>}
        {devices.length > 0 && <p className={NOTE}>{devices.map((d) => d.location || d.model || d.ip).join(", ")}</p>}
        <Files t={t} files={c.files} isAdmin={isAdmin} />
        <p className={NOTE}>{t("changes.readOnly")}</p>
      </div>
    )
  return (
    <div className={ITEM}>
      <div className={FIELDS}>
        <InlineField kind="date" label={t("changes.date")} value={c.date} onSave={(date) => set({ date })} />
        <InlineField kind="text" label={t("changes.by")} value={c.by} max={80} onSave={(by) => set({ by })} />
        <InlineField kind="area" label={t("changes.what")} value={c.what} max={4000} onSave={(what) => set({ what })} className="col-span-full" />
        <InlineField kind="area" label={t("changes.why")} value={c.why} max={2000} onSave={(why) => set({ why })} className="col-span-full" />
        <InlineField kind="area" label={t("changes.before")} value={c.before} max={4000} onSave={(before) => set({ before })} className="col-span-full" />
        <InlineField kind="area" label={t("changes.after")} value={c.after} max={4000} onSave={(after) => set({ after })} className="col-span-full" />
      </div>
      {s.devices.length > 0 && (
        <fieldset className="grid gap-1">
          <legend className="font-mono text-xs text-zinc-300">{t("changes.devices")}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {s.devices.map((d) => (
              <label key={d.id} className="flex min-h-9 items-center gap-2 text-sm text-zinc-200">
                <input type="checkbox" className="size-4" checked={c.deviceIds.includes(d.id)} onChange={(e) => set({ deviceIds: e.target.checked ? [...c.deviceIds, d.id] : c.deviceIds.filter((x) => x !== d.id) })} />
                {d.location || d.model || d.ip || t(`kindShort.${d.kind}`)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Files t={t} files={c.files} isAdmin={isAdmin} />
      {c.files.length < 20 && (
        <label className={`${SMALL} cursor-pointer`}>
          {busy ? t("changes.uploading") : t("changes.upload")}
          <input
            type="file"
            className="sr-only"
            accept=".rsc,.txt,.cfg,.conf,.pdf,image/*"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ""
              if (f) void upload(f)
            }}
          />
        </label>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-200">
          {error}
        </p>
      )}
      <ConfirmRemove label={t("sheet.remove")} question={t("changes.remove")} onRemove={() => up({ changes: s.changes.filter((x) => x.id !== c.id) })} />
    </div>
  )
}

function Files({ t, files, isAdmin }: { t: T; files: ChangeFile[]; isAdmin: boolean }) {
  if (!files.length) return null
  return (
    <div className="grid gap-1">
      <p className="font-mono text-xs text-zinc-300">{t("changes.files")}</p>
      <ul className="grid gap-1">
        {files.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-2 text-sm text-zinc-200">
            {f.name} <span className={NOTE}>{sizeLabel(f.size)}</span>
            {isAdmin && (
              <a className={SMALL} href={`/api/interno/administradas/archivos/${f.id}`} download={f.name}>
                {t("changes.download")}
              </a>
            )}
          </li>
        ))}
      </ul>
      {!isAdmin && <p className={NOTE}>{t("changes.filesAdminOnly")}</p>}
    </div>
  )
}
