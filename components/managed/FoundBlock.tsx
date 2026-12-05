"use client"

import { useState } from "react"
import { SheetBlock } from "@/components/sites/SheetBlock"
import type { Candidate } from "@/lib/managed/discovery"
import { newDevice, type DeviceKind, type ManagedSite } from "@/lib/managed/model"
import { ITEM, NOTE, SMALL, when, type Live, type T, type Up } from "./ui"

/** A guess at the kind from what the device said of itself (the team corrects it in Equipos). */
const kindOf = (c: Candidate): DeviceKind => {
  const p = `${c.platform} ${c.identity} ${c.host}`.toLowerCase()
  if (/switch|sw-|crs|css|catalyst/.test(p)) return "switch"
  if (/controller|controlador|cloud key|omada/.test(p)) return "controlador"
  if (/router|ccr|rb\d|hap|edgerouter|fortigate/.test(p)) return "router"
  return "ap"
}

/** What the edge router saw on the LAN that isn't in the inventory yet. */
export function FoundBlock({ t, s, up, live }: { t: T; s: ManagedSite; up: Up; live: Live | null }) {
  const [asked, setAsked] = useState(false)
  if (!live?.router) return null
  const search = async () => {
    const r = await fetch("/api/interno/administradas/router", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sitio: s.id, action: "discover" }) }).catch(() => null)
    setAsked(!!r?.ok)
  }
  const add = (c: Candidate) =>
    up({ devices: [...s.devices, newDevice(kindOf(c), { mac: c.mac, ip: c.ip, brand: c.vendor ?? "", model: c.platform, location: c.identity || c.host })] })
  return (
    <SheetBlock id="encontrados" title={t("found.title")}>
      <p className="text-sm text-zinc-400">{t("found.lead")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={SMALL} onClick={() => void search()}>
          {t("found.search")}
        </button>
        {asked && (
          <span role="status" className={NOTE}>
            {t("found.searching")}
          </span>
        )}
      </div>
      {live.candidates.length === 0 ? (
        <p className={NOTE}>{t("found.none")}</p>
      ) : (
        <ul className="grid gap-2">
          {live.candidates
            .filter((c) => !s.devices.some((d) => d.mac === c.mac) && !s.ignoredMacs.includes(c.mac))
            .map((c) => (
              <li key={c.mac} className={ITEM}>
                <p className="font-mono text-sm text-zinc-100">
                  {c.mac} · {c.ip || "—"} {c.vendor ? `· ${c.vendor}` : ""}
                </p>
                <p className={NOTE}>
                  {[c.identity, c.platform, c.host, t(`found.reasons.${c.reason}`), t("found.seen", { when: when(c.lastSeen) })].filter(Boolean).join(" · ")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={SMALL} onClick={() => add(c)}>
                    {t("found.add")}
                  </button>
                  <button type="button" className={SMALL} onClick={() => up({ ignoredMacs: [...s.ignoredMacs, c.mac] })}>
                    {t("found.ignore")}
                  </button>
                </div>
              </li>
            ))}
        </ul>
      )}
      {live.others > 0 && <p className={NOTE}>{t("found.others", { n: live.others })}</p>}
      {s.ignoredMacs.length > 0 && (
        <details className="grid gap-1">
          <summary className="cursor-pointer text-xs text-zinc-400">{t("found.ignored", { n: s.ignoredMacs.length })}</summary>
          <ul className="grid gap-1">
            {s.ignoredMacs.map((m) => (
              <li key={m} className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-zinc-300">{m}</span>
                <button type="button" className={SMALL} onClick={() => up({ ignoredMacs: s.ignoredMacs.filter((x) => x !== m) })}>
                  {t("found.undo")}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </SheetBlock>
  )
}
