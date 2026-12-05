"use client"

import { InlineField } from "@/components/interno/InlineField"
import { ConfirmRemove } from "@/components/sites/ConfirmRemove"
import { SheetBlock } from "@/components/sites/SheetBlock"
import { MAX_LANS, newLan, type Lan, type ManagedSite } from "@/lib/managed/model"
import { allocate, parseCidr, translatedCidr } from "@/lib/managed/translate"
import { ADD, FIELDS, ITEM, NOTE, type Live, type T, type Up } from "./ui"

/** The site's networks and the block each gets through the VPN (slots given here, kept once given). */
export function LanBlock({ t, s, up, live }: { t: T; s: ManagedSite; up: Up; live: Live | null }) {
  const n = live?.router?.n ?? null
  // The same check the access script runs: what the sheet shows is what gets pasted.
  const { lans: placed, refused } = allocate(s.lans)
  // Saving the LANs always goes through allocate, so a new or changed subnet gets (or loses) its slot right away.
  const save = (lans: Lan[]) => up({ lans: allocate(lans).lans })
  const patch = (id: string, p: Partial<Lan>) => save(s.lans.map((l) => (l.id === id ? { ...l, ...p, ...(p.subnet !== undefined && p.subnet !== l.subnet ? { slot: null } : {}) } : l)))
  const dhcp = s.devices.filter((d) => d.kind === "router" || d.kind === "modem" || d.kind === "controlador")
  return (
    <SheetBlock id="red" title={t("red.title")}>
      <p className="text-sm text-zinc-400">{t("red.lead")}</p>
      {s.lans.map((l) => {
        const why = refused.find((r) => r.lanId === l.id)
        const at = placed.find((x) => x.id === l.id) ?? l
        const cidr = n !== null ? translatedCidr(n, at) : null
        return (
          <div key={l.id} className={ITEM}>
            <div className={FIELDS}>
              <InlineField kind="text" label={t("red.name")} value={l.name} max={80} onSave={(name) => patch(l.id, { name })} />
              <InlineField kind="number" integer label={t("red.vlan")} value={l.vlan} min={1} max={4094} onSave={(vlan) => patch(l.id, { vlan })} />
              <InlineField kind="text" label={t("red.subnet")} value={l.subnet} max={40} check={(v) => (v.trim() && !parseCidr(v) ? t("red.subnetBad") : "")} onSave={(subnet) => patch(l.id, { subnet: subnet.trim() })} />
              <InlineField kind="text" label={t("red.gateway")} value={l.gateway} max={40} onSave={(gateway) => patch(l.id, { gateway: gateway.trim() })} />
              <InlineField kind="text" label={t("red.routerIp")} value={l.routerIp} max={40} onSave={(routerIp) => patch(l.id, { routerIp: routerIp.trim() })} />
              <InlineField kind="pick" label={t("red.dhcp")} value={l.dhcpDeviceId} options={[{ value: "", label: t("none") }, ...dhcp.map((d) => ({ value: d.id, label: `${t(`kindShort.${d.kind}`)} ${d.model || d.ip}` }))]} onSave={(dhcpDeviceId) => patch(l.id, { dhcpDeviceId })} />
              <InlineField
                kind="pick"
                label={t("red.masquerade")}
                hint={t("red.masqueradeHint")}
                value={l.masquerade ? "si" : "no"}
                options={[
                  { value: "no", label: t("yesNo.no") },
                  { value: "si", label: t("yesNo.yes") },
                ]}
                onSave={(v) => patch(l.id, { masquerade: v === "si" })}
              />
              <InlineField kind="area" label={t("red.notes")} value={l.notes} max={2000} onSave={(notes) => patch(l.id, { notes })} className="col-span-full" />
            </div>
            <p className={NOTE}>{why && l.subnet.trim() ? t(`red.refused.${why.reason}`) : cidr ? t("red.block", { cidr }) : t("red.noBlock")}</p>
            <ConfirmRemove label={t("sheet.remove")} question={t("red.remove")} onRemove={() => save(s.lans.filter((x) => x.id !== l.id))} />
          </div>
        )
      })}
      {s.lans.length < MAX_LANS && (
        <button type="button" className={ADD} onClick={() => save([...s.lans, newLan()])}>
          + {t("red.add")}
        </button>
      )}
    </SheetBlock>
  )
}
