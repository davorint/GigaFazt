"use client"

import { SheetBlock } from "@/components/sites/SheetBlock"
import type { ManagedSite } from "@/lib/managed/model"
import { CredentialSlot } from "./CredentialSlot"
import type { Live, T } from "./ui"

/**
 * Logins of devices, carriers or Wi-Fi removed from the sheet (spec: kept forever, "still revealable by admins under
 * History"; review 2026-12-05): grouped by what they belonged to. Admins only; nothing shows when there are none.
 */
export function RemovedLogins({ t, s, live, isAdmin, reload }: { t: T; s: ManagedSite; live: Live | null; isAdmin: boolean; reload: () => void }) {
  if (!live || !isAdmin || !live.canReveal) return null
  const present = new Set([...s.devices, ...s.carriers, ...s.wifis].map((x) => x.id))
  const gone = [...new Set(live.slots.filter((x) => !present.has(x.slotId)).map((x) => x.slotId))]
  if (!gone.length) return null
  return (
    <SheetBlock id="accesos-quitados" title={t("creds.removedTitle")}>
      <p className="text-sm text-zinc-400">{t("creds.removedLead")}</p>
      {gone.map((slotId) => (
        <div key={slotId} className="grid gap-1">
          <p className="font-mono text-xs text-zinc-400">{t("creds.removedItem", { id: slotId })}</p>
          <CredentialSlot t={t} siteId={s.id} slotId={slotId} slots={live.slots} canReveal reload={reload} />
        </div>
      ))}
    </SheetBlock>
  )
}
