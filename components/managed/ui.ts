import type { useTranslations } from "next-intl"
import { readState } from "@/lib/sync/state"
import type { ManagedSite } from "@/lib/managed/model"
import type { SlotView } from "@/lib/managed/secrets"
import type { Candidate } from "@/lib/managed/discovery"
import type { Uptime } from "@/lib/managed/monitor"

/** Shared by the managed network sheet's blocks (components/managed/*Block.tsx); styles from the deployment sheet. */
export type T = ReturnType<typeof useTranslations>
export type Up = (p: Partial<ManagedSite>) => void
export { ADD, FIELDS, FIELDS_WIDE, ITEM, NOTE, SMALL } from "@/components/sites/sheet-ui"

/** What GET /api/interno/administradas/estado answers (read on open and on "Actualizar"). */
export type LiveState = { deviceId: string; ip: string; up: boolean; rtt: number | null; loss: number | null; changedAt: string; seenAt: string }
export type Live = {
  router: { id: string; name: string; lastSeenAt: string; online: boolean; n: number | null } | null
  devices: LiveState[]
  carriers: (LiveState & { name: string })[]
  uptime: Record<string, Uptime>
  candidates: Candidate[]
  others: number
  slots: SlotView[]
  canReveal: boolean
  access: string
}

/** Patch one item of one of the site's lists. */
export function patchItem<K extends "carriers" | "lans" | "wifis" | "devices" | "changes" | "improvements" | "contacts">(s: ManagedSite, key: K, id: string, p: Partial<ManagedSite[K][number]>): Partial<ManagedSite> {
  return { [key]: (s[key] as { id: string }[]).map((x) => (x.id === id ? { ...x, ...p } : x)) } as Partial<ManagedSite>
}

/** JSON requests name who sends them (the shared password has no account: Actividad shows this name). */
export const jsonHeaders = () => ({ "content-type": "application/json", "x-interno-nombre": encodeURIComponent(readState().name) })
export const nameHeader = () => ({ "x-interno-nombre": encodeURIComponent(readState().name) })

export const when = (iso: string) => (iso ? new Date(iso).toLocaleString("es-MX", { timeZone: "America/Mexico_City", dateStyle: "short", timeStyle: "short" }) : "—")
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${(Math.floor(v * 1000) / 10).toFixed(1)} %`)
