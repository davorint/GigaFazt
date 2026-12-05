"use client"

import { useCallback, useEffect, useState, type MouseEvent } from "react"
import { managedLabel, type ManagedSite } from "@/lib/managed/model"
import { managedStore } from "@/lib/managed/store"
import { ChangesBlock } from "./ChangesBlock"
import { DevicesBlock } from "./DevicesBlock"
import { FoundBlock } from "./FoundBlock"
import { GeneralBlock } from "./GeneralBlock"
import { ImprovementsBlock } from "./ImprovementsBlock"
import { InternetBlock } from "./InternetBlock"
import { LanBlock } from "./LanBlock"
import { MoneyBlock } from "./MoneyBlock"
import { RemovedLogins } from "./RemovedLogins"
import { RouterBlock } from "./RouterBlock"
import { WifiBlock } from "./WifiBlock"
import { SMALL, type Live, type T } from "./ui"

/** Sync bodies stop at 2 MB: warn well before a site's record gets near it. */
const WARN_BYTES = 1_200_000

/**
 * One managed network on one screen, edited field by field like a deployment. Live state (router, devices, carriers,
 * what was found, which logins exist) is read when the sheet opens and on "Actualizar", never on a timer.
 */
export function ManagedSheet({ t, s, isAdmin, onBack }: { t: T; s: ManagedSite; isAdmin: boolean; onBack: (e?: MouseEvent<HTMLAnchorElement>) => void }) {
  // Each field saves the site as it is now in the store, so two quick edits never undo each other.
  const up = (p: Partial<ManagedSite>) => managedStore.save({ ...(managedStore.list().find((x) => x.id === s.id) ?? s), ...p })
  const [live, setLive] = useState<Live | null>(null)
  const [state, setState] = useState<"idle" | "loading" | "error" | "offline">("idle")
  const load = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return setState("offline")
    setState("loading")
    try {
      const r = await fetch(`/api/interno/administradas/estado?sitio=${encodeURIComponent(s.id)}`, { cache: "no-store" })
      if (!r.ok) throw new Error(String(r.status))
      setLive((await r.json()) as Live)
      setState("idle")
    } catch {
      setState(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error")
    }
  }, [s.id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read of the live state when the sheet opens (no timer afterwards)
    void load()
  }, [load])
  const size = JSON.stringify(s).length
  return (
    <div className="mt-6 grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a href="?" onClick={onBack} className="text-sm text-zinc-300 underline-offset-4 hover:text-foreground hover:underline">
          {t("sheet.back")}
        </a>
        <button type="button" onClick={() => void load()} disabled={state === "loading"} className={SMALL}>
          {state === "loading" ? t("sheet.refreshing") : t("sheet.refresh")}
        </button>
      </div>
      <h2 className="text-2xl font-light text-foreground">{managedLabel(s)}</h2>
      {state === "offline" && <p className="text-sm text-amber-200">{t("sheet.offline")}</p>}
      {state === "error" && (
        <p role="alert" className="text-sm text-red-200">
          {t("sheet.loadError")}
        </p>
      )}
      {size > WARN_BYTES && <p className="text-sm text-amber-200">{t("sheet.tooBig", { kb: Math.round(size / 1024) })}</p>}
      <GeneralBlock t={t} s={s} up={up} />
      <DevicesBlock t={t} s={s} up={up} live={live} isAdmin={isAdmin} reload={load} />
      <div className="grid gap-4 lg:grid-cols-2">
        <InternetBlock t={t} s={s} up={up} live={live} isAdmin={isAdmin} reload={load} />
        <LanBlock t={t} s={s} up={up} live={live} />
      </div>
      <WifiBlock t={t} s={s} up={up} live={live} isAdmin={isAdmin} reload={load} />
      <RemovedLogins t={t} s={s} live={live} isAdmin={isAdmin} reload={load} />
      <RouterBlock t={t} s={s} live={live} isAdmin={isAdmin} reload={load} />
      <FoundBlock t={t} s={s} up={up} live={live} />
      <ChangesBlock t={t} s={s} up={up} isAdmin={isAdmin} />
      <ImprovementsBlock t={t} s={s} up={up} />
      <MoneyBlock t={t} s={s} />
    </div>
  )
}
