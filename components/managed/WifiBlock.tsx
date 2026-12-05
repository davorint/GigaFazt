"use client"

import { InlineField } from "@/components/interno/InlineField"
import { ConfirmRemove } from "@/components/sites/ConfirmRemove"
import { SheetBlock } from "@/components/sites/SheetBlock"
import { MAX_WIFIS, WIFI_BANDS, WIFI_SECURITY, newWifi, type ManagedSite, type WifiBand } from "@/lib/managed/model"
import { CredentialSlot } from "./CredentialSlot"
import { ADD, FIELDS, ITEM, patchItem, type Live, type T, type Up, jsonHeaders } from "./ui"

const BAND_SETS: WifiBand[][] = [["2.4"], ["5"], ["2.4", "5"], ["2.4", "5", "6"], ["5", "6"], ["6"]]

/** The site's Wi-Fi networks; the key is a login like any other (admins only). */
export function WifiBlock({ t, s, up, live, isAdmin, reload }: { t: T; s: ManagedSite; up: Up; live: Live | null; isAdmin: boolean; reload: () => void }) {
  const aps = s.devices.filter((d) => (d.kind === "ap" || d.kind === "controlador" || d.kind === "router") && d.status === "activo")
  const retire = (slotId: string) => void fetch("/api/interno/administradas/secretos", { method: "POST", headers: jsonHeaders(), body: JSON.stringify({ sitio: s.id, action: "retire", slotId }) }).then(reload, () => undefined)
  return (
    <SheetBlock id="wifi" title={t("wifi.title")}>
      {s.wifis.map((w) => (
        <div key={w.id} className={ITEM}>
          <div className={FIELDS}>
            <InlineField kind="text" label={t("wifi.ssid")} value={w.ssid} max={64} onSave={(ssid) => up(patchItem(s, "wifis", w.id, { ssid }))} />
            <InlineField
              kind="pick"
              label={t("wifi.bands")}
              value={w.bands.join("+")}
              options={[{ value: "", label: t("none") }, ...BAND_SETS.map((b) => ({ value: b.join("+"), label: b.map((x) => `${x} GHz`).join(" + ") }))]}
              onSave={(v) => up(patchItem(s, "wifis", w.id, { bands: WIFI_BANDS.filter((b) => v.split("+").includes(b)) }))}
            />
            <InlineField kind="pick" label={t("wifi.security")} value={w.security} options={WIFI_SECURITY.map((x) => ({ value: x, label: t(`security.${x}`) }))} onSave={(v) => up(patchItem(s, "wifis", w.id, { security: v as (typeof WIFI_SECURITY)[number] }))} />
            <InlineField kind="pick" label={t("wifi.lan")} value={w.lanId} options={[{ value: "", label: t("none") }, ...s.lans.map((l) => ({ value: l.id, label: l.name || l.subnet }))]} onSave={(lanId) => up(patchItem(s, "wifis", w.id, { lanId }))} />
            <InlineField kind="area" label={t("wifi.notes")} value={w.notes} max={2000} onSave={(notes) => up(patchItem(s, "wifis", w.id, { notes }))} className="col-span-full" />
          </div>
          {aps.length > 0 && (
            <fieldset className="grid gap-1">
              <legend className="font-mono text-xs text-zinc-300">{t("wifi.aps")}</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {aps.map((d) => (
                  <label key={d.id} className="flex min-h-9 items-center gap-2 text-sm text-zinc-200">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={w.deviceIds.includes(d.id)}
                      onChange={(e) => up(patchItem(s, "wifis", w.id, { deviceIds: e.target.checked ? [...w.deviceIds, d.id] : w.deviceIds.filter((x) => x !== d.id) }))}
                    />
                    {d.location || d.model || d.ip || t(`kindShort.${d.kind}`)}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {live && <CredentialSlot t={t} siteId={s.id} slotId={w.id} slots={live.slots} canReveal={isAdmin && live.canReveal} reload={reload} />}
          <ConfirmRemove
            label={t("sheet.remove")}
            question={t("wifi.remove")}
            onRemove={() => {
              up({ wifis: s.wifis.filter((x) => x.id !== w.id) })
              retire(w.id)
            }}
          />
        </div>
      ))}
      {s.wifis.length < MAX_WIFIS && (
        <button type="button" className={ADD} onClick={() => up({ wifis: [...s.wifis, newWifi()] })}>
          + {t("wifi.add")}
        </button>
      )}
    </SheetBlock>
  )
}
