"use client"

import { InlineField } from "@/components/interno/InlineField"
import { ConfirmRemove } from "@/components/sites/ConfirmRemove"
import { SheetBlock } from "@/components/sites/SheetBlock"
import { IMPROVEMENT_STATUSES, PRIORITIES, newImprovement, type Improvement, type ManagedSite } from "@/lib/managed/model"
import { ADD, FIELDS, ITEM, NOTE, patchItem, type T, type Up } from "./ui"

const ORDER = { alta: 0, media: 1, baja: 2 } as const

/** What we propose to improve (the "improve" part of the job), open ones first by priority. */
export function ImprovementsBlock({ t, s, up }: { t: T; s: ManagedSite; up: Up }) {
  const open = (i: Improvement) => (i.status === "propuesta" || i.status === "aprobada" ? 0 : 1)
  const list = [...s.improvements].sort((a, b) => open(a) - open(b) || ORDER[a.priority] - ORDER[b.priority])
  return (
    <SheetBlock id="mejoras" title={t("improvements.title")}>
      <button type="button" className={ADD} onClick={() => up({ improvements: [newImprovement(), ...s.improvements] })}>
        + {t("improvements.add")}
      </button>
      {list.length === 0 && <p className={NOTE}>{t("improvements.none")}</p>}
      {list.map((i) => {
        const set = (p: Partial<Improvement>) => up(patchItem(s, "improvements", i.id, p))
        return (
          <div key={i.id} className={ITEM}>
            <div className={FIELDS}>
              <InlineField kind="text" label={t("improvements.titleField")} value={i.title} max={200} onSave={(title) => set({ title })} className="col-span-full" />
              <InlineField kind="pick" label={t("improvements.priority")} value={i.priority} options={PRIORITIES.map((p) => ({ value: p, label: t(`priorities.${p}`) }))} onSave={(v) => set({ priority: v as Improvement["priority"] })} />
              <InlineField kind="pick" label={t("improvements.status")} value={i.status} options={IMPROVEMENT_STATUSES.map((p) => ({ value: p, label: t(`improvementStatuses.${p}`) }))} onSave={(v) => set({ status: v as Improvement["status"] })} />
              <InlineField kind="date" label={t("improvements.doneDate")} value={i.doneDate} onSave={(doneDate) => set({ doneDate })} />
              <InlineField kind="pick" label={t("improvements.change")} value={i.changeId} options={[{ value: "", label: t("none") }, ...s.changes.map((c) => ({ value: c.id, label: `${c.date} · ${c.what.slice(0, 40)}` }))]} onSave={(changeId) => set({ changeId })} />
              <InlineField kind="area" label={t("improvements.why")} value={i.why} max={2000} onSave={(why) => set({ why })} className="col-span-full" />
            </div>
            <ConfirmRemove label={t("sheet.remove")} question={t("improvements.remove")} onRemove={() => up({ improvements: s.improvements.filter((x) => x.id !== i.id) })} />
          </div>
        )
      })}
    </SheetBlock>
  )
}
