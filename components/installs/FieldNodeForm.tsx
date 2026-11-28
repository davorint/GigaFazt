"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"
import { TextField } from "@/components/mikrotik/TextField"
import { PickField } from "@/components/surveys/SurveyFields"
import type { Installation } from "@/lib/installs/model"
import { NODE_KINDS, newNode, nodeTitle, outputsOf, type NodeKind, type OpticalNode } from "@/lib/optical/model"
import type { Site } from "@/lib/sites/model"
import { SPLIT_RATIOS, TAP_RATIOS, type TapRatio } from "@/lib/survey/design"
import { readState } from "@/lib/sync/state"
import { BTN, PRIMARY } from "./InstallsApp"

/** "1=301, 2=302" → { 1: "301", 2: "302" } (outputs within the element's). */
export function parseApartments(raw: string, outputs: number): Record<number, string> {
  const out: Record<number, string> = {}
  for (const part of raw.split(/[,;\n]/)) {
    const m = part.trim().match(/^(\d{1,2})\s*[=:]\s*(.{1,20})$/)
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= outputs) out[Number(m[1])] = m[2].trim()
  }
  return out
}

/**
 * An element the installer built that the Red óptica doesn't have (owner, 2026-11-28: designed ahead when possible,
 * installers can add on site): it joins the deployment's tree as "agregado en campo · por revisar" for an admin.
 */
export function FieldNodeForm({ site, job, onAdd, onCancel }: { site: Site; job: Installation; onAdd: (n: OpticalNode) => void; onCancel: () => void }) {
  const t = useTranslations("instalaciones")
  const kinds = Object.fromEntries(NODE_KINDS.map((k) => [k, t(`kinds.${k}`)])) as Record<NodeKind, string>
  const [kind, setKind] = useState<NodeKind>("caja")
  const [ratio, setRatio] = useState("8")
  const [tap, setTap] = useState("10")
  const [parent, setParent] = useState("")
  const [floor, setFloor] = useState("")
  const [label, setLabel] = useState("")
  const [apts, setApts] = useState("")
  const [error, setError] = useState("")
  const parents = [
    ...site.rooms.flatMap((r) => r.ports.map((p) => ({ value: `p:${p.id}`, label: t("field.port", { port: p.port || "—" }) }))),
    ...site.optical
      .filter((n) => !n.retired)
      .flatMap((n) => Array.from({ length: outputsOf(n) }, (_, k) => ({ value: `n:${n.id}:${k + 1}`, label: t("field.output", { name: nodeTitle(n, kinds), n: k + 1 }) }))),
  ]
  const add = () => {
    if (!parent) return setError(t("field.missingParent"))
    const [k, id, out] = parent.split(":")
    const r = kind === "plc" || kind === "caja" ? Number(ratio) : 0
    const n = newNode({
      kind,
      ratio: r,
      tap: kind === "fbt" ? (Number(tap) as TapRatio) : null,
      label: label.trim(),
      place: { roomId: "", towerId: job.towerId, floor: floor.trim() && Number.isInteger(Number(floor)) ? Number(floor) : null },
      parent: k === "p" ? { portId: id, nodeId: "", output: 1 } : { portId: "", nodeId: id, output: Number(out) },
      origin: "campo",
      addedBy: readState().name || job.installers[0] || "",
      addedAt: new Date().toISOString(),
      reviewed: false,
    })
    onAdd({ ...n, apartments: parseApartments(apts, outputsOf(n)) })
  }
  return (
    <section aria-labelledby="field-node" className="grid gap-3 rounded-xl border border-white/15 p-3">
      <h3 id="field-node" className="text-sm font-medium text-foreground">
        {t("field.title")}
      </h3>
      <p className="text-xs text-zinc-400">{t("field.intro")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <PickField label={t("field.kind")} value={kind} onChange={setKind} options={NODE_KINDS.map((k) => ({ value: k, label: kinds[k] }))} />
        {(kind === "plc" || kind === "caja") && (
          <PickField label={t("field.ratio")} value={ratio} onChange={setRatio} options={[...(kind === "caja" ? [{ value: "0", label: t("field.noSplitter") }] : []), ...SPLIT_RATIOS.map((r) => ({ value: String(r), label: `1:${r}` }))]} />
        )}
        {kind === "fbt" && <PickField label={t("field.tap")} value={tap} onChange={setTap} options={TAP_RATIOS.map((p) => ({ value: String(p), label: `${p}/${100 - p}` }))} />}
        <PickField label={t("field.parent")} value={parent} onChange={setParent} options={[{ value: "", label: t("field.pickParent") }, ...parents]} />
        <TextField label={t("field.floor")} value={floor} onChange={setFloor} />
        <TextField label={t("field.label")} value={label} onChange={setLabel} />
        <TextField label={t("field.apartments")} value={apts} onChange={setApts} hint={t("field.apartmentsHint")} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY} onClick={add}>
          {t("field.add")}
        </button>
        <button type="button" className={BTN} onClick={onCancel}>
          {t("field.cancel")}
        </button>
      </div>
    </section>
  )
}
