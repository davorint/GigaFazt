"use client"

import { InlineField } from "@/components/interno/InlineField"
import { ConfirmRemove } from "@/components/sites/ConfirmRemove"
import { SheetBlock } from "@/components/sites/SheetBlock"
import { CARRIER_ROLES, newCarrier, type ManagedSite } from "@/lib/managed/model"
import { CredentialSlot } from "./CredentialSlot"
import { ADD, FIELDS, ITEM, NOTE, patchItem, type Live, type T, type Up } from "./ui"

/** The 1–2 carrier links GigaFazt hires for the site, with what the edge router says of their gateways. */
export function InternetBlock({ t, s, up, live, isAdmin, reload }: { t: T; s: ManagedSite; up: Up; live: Live | null; isAdmin: boolean; reload: () => void }) {
  const modems = s.devices.filter((d) => d.kind === "modem" || d.kind === "router")
  const retire = (slotId: string) => void fetch("/api/interno/administradas/secretos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sitio: s.id, action: "retire", slotId }) }).then(reload, () => undefined)
  return (
    <SheetBlock id="internet" title={t("internet.title")}>
      <p className="text-sm text-zinc-400">{t("internet.lead")}</p>
      {live && (
        <div className="grid gap-1" aria-label={t("internet.live")}>
          {live.carriers.length === 0 ? (
            <p className={NOTE}>{t("internet.noLive")}</p>
          ) : (
            live.carriers.map((c) => (
              <p key={c.deviceId} className={`${NOTE} ${c.up ? "text-emerald-300" : "text-red-300"}`}>
                {t("internet.gateway", { name: c.name, state: c.up ? t("internet.upState") : t("internet.downState"), rtt: c.up && c.rtt !== null ? ` · ${c.rtt} ms` : "" })}
              </p>
            ))
          )}
        </div>
      )}
      {s.carriers.map((c) => (
        <div key={c.id} className={ITEM}>
          <div className={FIELDS}>
            <InlineField kind="text" label={t("internet.name")} value={c.name} max={120} onSave={(name) => up(patchItem(s, "carriers", c.id, { name }))} />
            <InlineField kind="pick" label={t("internet.role")} value={c.role} options={CARRIER_ROLES.map((r) => ({ value: r, label: t(`roles.${r}`) }))} onSave={(v) => up(patchItem(s, "carriers", c.id, { role: v as (typeof CARRIER_ROLES)[number] }))} />
            <InlineField kind="text" label={t("internet.account")} value={c.account} max={80} onSave={(account) => up(patchItem(s, "carriers", c.id, { account }))} />
            <InlineField kind="text" type="tel" label={t("internet.supportPhone")} value={c.supportPhone} max={40} onSave={(supportPhone) => up(patchItem(s, "carriers", c.id, { supportPhone }))} />
            <InlineField kind="number" label={t("internet.down")} unit="Mbps" value={c.downMbps} min={0} max={1e6} onSave={(downMbps) => up(patchItem(s, "carriers", c.id, { downMbps }))} />
            <InlineField kind="number" label={t("internet.up")} unit="Mbps" value={c.upMbps} min={0} max={1e6} onSave={(upMbps) => up(patchItem(s, "carriers", c.id, { upMbps }))} />
            <InlineField kind="text" label={t("internet.ip")} value={c.ip} max={60} onSave={(ip) => up(patchItem(s, "carriers", c.id, { ip }))} />
            <InlineField kind="number" label={t("internet.monthly")} unit="MXN" value={c.monthly} min={0} max={1e7} onSave={(monthly) => up(patchItem(s, "carriers", c.id, { monthly }))} />
            <InlineField kind="pick" label={t("internet.modem")} value={c.modemDeviceId} options={[{ value: "", label: t("none") }, ...modems.map((d) => ({ value: d.id, label: `${t(`kindShort.${d.kind}`)} ${d.model || d.ip || d.serial}` }))]} onSave={(modemDeviceId) => up(patchItem(s, "carriers", c.id, { modemDeviceId }))} />
            <InlineField kind="area" label={t("internet.notes")} value={c.notes} max={2000} onSave={(notes) => up(patchItem(s, "carriers", c.id, { notes }))} className="col-span-full" />
          </div>
          {live && <CredentialSlot t={t} siteId={s.id} slotId={c.id} slots={live.slots} canReveal={isAdmin && live.canReveal} reload={reload} />}
          <ConfirmRemove
            label={t("sheet.remove")}
            question={t("internet.remove")}
            onRemove={() => {
              up({ carriers: s.carriers.filter((x) => x.id !== c.id) })
              retire(c.id)
            }}
          />
        </div>
      ))}
      {s.carriers.length < 4 && (
        <button type="button" className={ADD} onClick={() => up({ carriers: [...s.carriers, newCarrier({ role: s.carriers.length ? "respaldo" : "principal" })] })}>
          + {t("internet.add")}
        </button>
      )}
    </SheetBlock>
  )
}
