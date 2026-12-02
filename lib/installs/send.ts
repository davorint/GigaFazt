/**
 * Sending readings from the phone: straight away when there's signal, else into the outbox (lib/installs/outbox.ts),
 * sent again on load, when signal returns, or on demand. Browser only.
 */
import { readState } from "../sync/state"
import { dropReading, keepReading, waitingReadings, type PendingReading } from "./outbox"
import type { Reading } from "./reading"

/** Saved (with the server's verdict); "wait" (no signal or the server failed: kept in the outbox); "bad" (refused, with why). */
/** `light`: the server also kept it as the client's light (a new apartment's drop end). */
export type SendResult = { reading: Reading; light?: boolean } | "wait" | { bad: string }

async function post(p: PendingReading): Promise<SendResult> {
  const form = new FormData()
  for (const [k, v] of Object.entries(p.fields)) form.set(k, v)
  if (p.photo) form.set("foto", p.photo, p.photoName || "lectura.jpg")
  const r = await fetch("/api/interno/instalaciones/lectura", { method: "POST", headers: { "x-interno-nombre": encodeURIComponent(readState().name) }, body: form }).catch(() => null)
  if (!r || r.status >= 500 || r.status === 401) return "wait"
  const b = (await r.json().catch(() => ({}))) as { reading?: Reading; light?: boolean; error?: string }
  if (!r.ok) return { bad: b.error ?? String(r.status) }
  return b.reading ? { reading: b.reading, light: !!b.light } : "wait"
}

/** Sends one reading; anything that can't go now waits in the outbox (false when the phone can't keep it either). */
export async function sendReading(p: PendingReading): Promise<SendResult | "lost"> {
  const r = await post(p)
  if (r !== "wait") return r
  return (await keepReading(p)) ? "wait" : "lost"
}

/** Sends what waits, oldest first; stops at the first that still can't go. Refused ones are dropped and counted. */
export async function flushReadings(): Promise<{ sent: Reading[]; bad: number; left: number }> {
  const sent: Reading[] = []
  let bad = 0
  const list = (await waitingReadings()).sort((a, b) => a.at.localeCompare(b.at))
  let i = 0
  for (; i < list.length; i++) {
    const r = await post(list[i])
    if (r === "wait") break
    if ("reading" in r) sent.push(r.reading)
    else bad++
    await dropReading(list[i].id)
  }
  return { sent, bad, left: list.length - i }
}
