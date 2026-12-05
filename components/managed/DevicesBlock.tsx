"use client"

import { useState } from "react"
import { InlineField } from "@/components/interno/InlineField"
import { CopyButton } from "@/components/mikrotik/CopyButton"
import { ConfirmRemove } from "@/components/sites/ConfirmRemove"
import { SheetBlock } from "@/components/sites/SheetBlock"
import { ACCESS_KINDS, DEVICE_KINDS, MAX_DEVICES, MAX_TARGETS, isIpv4, newDevice, normalizeMac, type AccessKind, type Device, type DeviceKind, type ManagedSite } from "@/lib/managed/model"
import { allocate, translatedIp } from "@/lib/managed/translate"
import { CredentialSlot } from "./CredentialSlot"
import { ADD, FIELDS, ITEM, NOTE, SMALL, patchItem, pct, when, type Live, type T, type Up, jsonHeaders } from "./ui"

/** The inventory: every device GigaFazt manages at the site, its live state, how to reach it and its logins. */
export function DevicesBlock({ t, s, up, live, isAdmin, reload }: { t: T; s: ManagedSite; up: Up; live: Live | null; isAdmin: boolean; reload: () => void }) {
  const active = s.devices.filter((d) => d.status === "activo")
  const retired = s.devices.filter((d) => d.status !== "activo")
  const watched = new Set(active.filter((d) => d.monitor && isIpv4(d.ip)).map((d) => d.ip)).size
  const down = active.filter((d) => live?.devices.find((x) => x.deviceId === d.id)?.up === false).length
  const card = (d: Device) => <DeviceCard key={d.id} t={t} s={s} d={d} up={up} live={live} isAdmin={isAdmin} reload={reload} />
  return (
    <SheetBlock id="equipos" title={t("devices.title")} aside={t("devices.count", { active: active.length, down })}>
      <p className="text-sm text-zinc-400">{t("devices.lead")}</p>
      {watched > MAX_TARGETS && <p className="text-sm text-amber-200">{t("devices.tooMany", { max: MAX_TARGETS, n: watched - MAX_TARGETS })}</p>}
      {active.map(card)}
      {s.devices.length < MAX_DEVICES && <div className="flex flex-wrap gap-2">
        {DEVICE_KINDS.map((k) => (
          <button key={k} type="button" className={ADD} onClick={() => up({ devices: [...s.devices, newDevice(k)] })}>
            + {t("devices.add")} {t(`kindShort.${k}`)}
          </button>
        ))}
      </div>}
      {retired.length > 0 && (
        <details className="grid gap-2">
          <summary className="cursor-pointer text-sm text-zinc-300">{t("devices.retired", { n: retired.length })}</summary>
          {retired.map(card)}
        </details>
      )}
    </SheetBlock>
  )
}

function DeviceCard({ t, s, d, up, live, isAdmin, reload }: { t: T; s: ManagedSite; d: Device; up: Up; live: Live | null; isAdmin: boolean; reload: () => void }) {
  const set = (p: Partial<Device>) => up(patchItem(s, "devices", d.id, p))
  const state = live?.devices.find((x) => x.deviceId === d.id)
  const uptime = live?.uptime[d.id]
  // Slots as the access script places them, so the address shown is the one that works.
  const lans = allocate(s.lans).lans
  const lan = lans.find((l) => l.id === d.lanId) ?? lans.find((l) => l.subnet && d.ip && translatedIp(0, { ...l, slot: 0 }, d.ip) !== null)
  const n = live?.router?.n ?? null
  const vpn = n !== null && lan && isIpv4(d.ip) ? translatedIp(n, lan, d.ip) : null
  const others = s.devices.filter((x) => x.id !== d.id)
  const pickDevice = [{ value: "", label: t("none") }, ...others.map((x) => ({ value: x.id, label: `${t(`kindShort.${x.kind}`)} ${x.location || x.model || x.ip || x.serial}`.trim() }))]
  const web = d.access.find((a) => a.kind === "https" || a.kind === "http")
  const name = `${t(`kindShort.${d.kind}`)} · ${d.location || d.model || d.ip || "—"}`
  // Folded to one line (a site has 50+ APs); a device just added opens to be filled in.
  const [open, setOpen] = useState(!d.ip && !d.model && !d.serial && !d.location)
  return (
    <article className={ITEM} aria-label={name}>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="group grid gap-1">
      <summary className="flex min-h-9 cursor-pointer list-none flex-wrap items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
        <h3 className="text-sm font-medium text-zinc-100">
          <span aria-hidden="true" className="mr-1 inline-block text-zinc-400 transition-transform group-open:rotate-90">›</span>
          {name}
          {d.ip && <span className="ml-2 font-mono text-xs font-normal text-zinc-400">{d.ip}</span>}
        </h3>
        {d.monitor && d.status === "activo" && (
          <span className={`font-mono text-xs ${state ? (state.up ? "text-emerald-300" : "text-red-300") : "text-zinc-400"}`}>
            {state ? (state.up ? `${t("devices.upState")}${state.rtt !== null ? ` · ${state.rtt} ms` : ""}` : t("devices.downState", { since: when(state.changedAt) })) : t("devices.unknownState")}
          </span>
        )}
      </summary>
      <div className="mt-1 grid gap-1">
      {uptime && <p className={NOTE}>{t("devices.uptime", { d1: pct(uptime.d1), d7: pct(uptime.d7), d30: pct(uptime.d30) })}</p>}
      {vpn && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={NOTE}>{t("devices.vpnIp", { ip: vpn })}</span>
          <CopyButton text={vpn} label={t("sheet.copy")} done={t("sheet.copied")} />
          {web && (
            <a className={SMALL} href={`${web.kind}://${vpn}${web.port ? `:${web.port}` : ""}`} target="_blank" rel="noreferrer noopener">
              {t("devices.openLink")}
            </a>
          )}
        </div>
      )}
      <div className={FIELDS}>
        <InlineField kind="pick" label={t("devices.kind")} value={d.kind} options={DEVICE_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) }))} onSave={(v) => set({ kind: v as DeviceKind })} />
        <InlineField kind="text" label={t("devices.brand")} value={d.brand} max={60} onSave={(brand) => set({ brand })} />
        <InlineField kind="text" label={t("devices.model")} value={d.model} max={80} onSave={(model) => set({ model })} />
        <InlineField kind="text" label={t("devices.serial")} value={d.serial} max={60} onSave={(serial) => set({ serial: serial.toUpperCase() })} />
        <InlineField kind="text" label={t("devices.mac")} value={d.mac} max={40} check={(v) => (v.trim() && !normalizeMac(v) ? t("devices.macBad") : "")} onSave={(mac) => set({ mac: normalizeMac(mac) })} />
        <InlineField kind="text" label={t("devices.firmware")} value={d.firmware} max={60} onSave={(firmware) => set({ firmware })} />
        <InlineField kind="text" label={t("devices.ip")} value={d.ip} max={40} check={(v) => (v.trim() && !isIpv4(v.trim()) ? t("devices.ipBad") : "")} onSave={(ip) => set({ ip: ip.trim() })} />
        <InlineField kind="pick" label={t("devices.lan")} value={d.lanId} options={[{ value: "", label: t("none") }, ...s.lans.map((l) => ({ value: l.id, label: l.name || l.subnet }))]} onSave={(lanId) => set({ lanId })} />
        <InlineField kind="text" label={t("devices.location")} value={d.location} max={200} onSave={(location) => set({ location })} />
        <InlineField kind="pick" label={t("devices.uplink")} value={d.uplinkDeviceId} options={pickDevice} onSave={(uplinkDeviceId) => set({ uplinkDeviceId })} />
        <InlineField kind="text" label={t("devices.uplinkPort")} value={d.uplinkPort} max={40} onSave={(uplinkPort) => set({ uplinkPort })} />
        <InlineField kind="pick" label={t("devices.poe")} value={d.poeDeviceId} options={pickDevice} onSave={(poeDeviceId) => set({ poeDeviceId })} />
        <InlineField kind="text" label={t("devices.poePort")} value={d.poePort} max={40} onSave={(poePort) => set({ poePort })} />
        <InlineField kind="date" label={t("devices.warranty")} value={d.warrantyEnd} onSave={(warrantyEnd) => set({ warrantyEnd })} />
        <InlineField
          kind="pick"
          label={t("devices.monitor")}
          value={d.monitor ? "si" : "no"}
          options={[
            { value: "si", label: t("yesNo.yes") },
            { value: "no", label: t("yesNo.no") },
          ]}
          onSave={(v) => set({ monitor: v === "si" })}
        />
        <InlineField kind="pick" label={t("devices.status")} value={d.status} options={(["activo", "retirado"] as const).map((x) => ({ value: x, label: t(`devices.statuses.${x}`) }))} onSave={(v) => set({ status: v as Device["status"] })} />
        <InlineField kind="area" label={t("devices.notes")} value={d.notes} max={2000} onSave={(notes) => set({ notes })} className="col-span-full" />
      </div>
      <h4 className="text-xs font-medium tracking-wide text-zinc-300 uppercase">{t("devices.accessTitle")}</h4>
      {d.access.map((a, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto] items-end gap-2">
          <div className={FIELDS}>
            <InlineField kind="pick" label={t("devices.accessKind")} value={a.kind} options={ACCESS_KINDS.map((k) => ({ value: k, label: t(`access.${k}`) }))} onSave={(v) => set({ access: d.access.map((x, j) => (j === i ? { ...x, kind: v as AccessKind } : x)) })} />
            <InlineField kind="number" integer label={t("devices.accessPort")} value={a.port} min={1} max={65535} onSave={(port) => set({ access: d.access.map((x, j) => (j === i ? { ...x, port } : x)) })} />
            <InlineField kind="text" label={t("devices.accessAccount")} value={a.account} max={120} onSave={(account) => set({ access: d.access.map((x, j) => (j === i ? { ...x, account } : x)) })} />
          </div>
          <button type="button" className={SMALL} aria-label={`${t("sheet.remove")} ${t(`access.${a.kind}`)}`} onClick={() => set({ access: d.access.filter((_, j) => j !== i) })}>
            ×
          </button>
        </div>
      ))}
      {d.access.length < 8 && (
        <button type="button" className={ADD} onClick={() => set({ access: [...d.access, { kind: "https", port: 443, account: "" }] })}>
          + {t("devices.addAccess")}
        </button>
      )}
      {live && <CredentialSlot t={t} siteId={s.id} slotId={d.id} slots={live.slots} canReveal={isAdmin && live.canReveal} reload={reload} />}
      <ConfirmRemove
        label={t("sheet.remove")}
        question={t("devices.remove")}
        onRemove={() => {
          up({ devices: s.devices.filter((x) => x.id !== d.id) })
          void fetch("/api/interno/administradas/secretos", { method: "POST", headers: jsonHeaders(), body: JSON.stringify({ sitio: s.id, action: "retire", slotId: d.id }) }).then(reload, () => undefined)
        }}
      />
      </div>
      </details>
    </article>
  )
}
