"use client"

import { InlineField } from "@/components/interno/InlineField"
import { ClientPick } from "@/components/clients/ClientPick"
import { ConfirmRemove } from "@/components/sites/ConfirmRemove"
import { SheetBlock } from "@/components/sites/SheetBlock"
import { newSiteContact } from "@/lib/sites/model"
import { SITE_STATUSES, type ManagedSite } from "@/lib/managed/model"
import { ADD, FIELDS, ITEM, patchItem, type T, type Up } from "./ui"

/** Who owns the network, where it is, how to get in, what was agreed. */
export function GeneralBlock({ t, s, up }: { t: T; s: ManagedSite; up: Up }) {
  const yesNo = [
    { value: "si", label: t("yesNo.yes") },
    { value: "no", label: t("yesNo.no") },
  ]
  return (
    <SheetBlock id="general" title={t("general.title")}>
      <div className={FIELDS}>
        <InlineField kind="text" label={t("general.name")} value={s.name} max={200} onSave={(name) => up({ name })} />
        <InlineField kind="pick" label={t("general.status")} value={s.status} options={SITE_STATUSES.map((x) => ({ value: x, label: t(`statuses.${x}`) }))} onSave={(v) => up({ status: v as ManagedSite["status"] })} />
        <InlineField kind="pick" label={t("general.alerts")} hint={t("general.alertsHint")} value={s.alerts ? "si" : "no"} options={yesNo} onSave={(v) => up({ alerts: v === "si" })} />
        <InlineField kind="text" label={t("general.address")} value={s.address} max={300} onSave={(address) => up({ address })} className="col-span-full" />
        <InlineField kind="text" label={t("general.municipality")} value={s.municipality} max={120} onSave={(municipality) => up({ municipality })} />
        <InlineField kind="text" label={t("general.state")} value={s.state} max={120} onSave={(state) => up({ state })} />
        <InlineField kind="date" label={t("general.start")} value={s.start} onSave={(start) => up({ start })} />
        <InlineField kind="text" label={t("general.accessHours")} value={s.accessHours} max={300} onSave={(accessHours) => up({ accessHours })} />
        <InlineField kind="text" label={t("general.keys")} value={s.keys} max={500} onSave={(keys) => up({ keys })} />
        <InlineField kind="text" label={t("general.feeNote")} value={s.feeNote} max={500} onSave={(feeNote) => up({ feeNote })} />
        <InlineField kind="area" label={t("general.accessRules")} value={s.accessRules} max={2000} onSave={(accessRules) => up({ accessRules })} className="col-span-full" />
        <InlineField kind="area" label={t("general.notes")} value={s.notes} max={4000} onSave={(notes) => up({ notes })} className="col-span-full" />
      </div>
      <ClientPick label={t("general.owner")} searchLabel={t("general.ownerSearch")} searchHint={t("general.ownerHint")} noneLabel={t("none")} value={s.ownerClientId} onChange={(ownerClientId) => up({ ownerClientId })} />
      <h3 className="text-sm font-medium text-zinc-200">{t("general.contacts")}</h3>
      {s.contacts.map((c) => (
        <div key={c.id} className={ITEM}>
          <div className={FIELDS}>
            <InlineField kind="text" label={t("general.contactName")} value={c.name} max={200} onSave={(name) => up(patchItem(s, "contacts", c.id, { name }))} />
            <InlineField kind="text" label={t("general.contactRole")} value={c.role} max={80} onSave={(role) => up(patchItem(s, "contacts", c.id, { role }))} />
            <InlineField kind="text" type="tel" label={t("general.contactPhone")} value={c.phone} max={40} onSave={(phone) => up(patchItem(s, "contacts", c.id, { phone }))} />
            <InlineField kind="text" type="email" label={t("general.contactEmail")} value={c.email} max={200} onSave={(email) => up(patchItem(s, "contacts", c.id, { email }))} />
          </div>
          <ConfirmRemove label={t("sheet.remove")} question={t("general.removeContact")} onRemove={() => up({ contacts: s.contacts.filter((x) => x.id !== c.id) })} />
        </div>
      ))}
      <button type="button" className={ADD} onClick={() => up({ contacts: [...s.contacts, newSiteContact()] })}>
        + {t("general.addContact")}
      </button>
    </SheetBlock>
  )
}
