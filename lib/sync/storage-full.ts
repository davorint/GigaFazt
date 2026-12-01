/**
 * This phone couldn't save records (localStorage full, or blocked): the stores keep the change in memory only, so it
 * would be lost on reload unless it synced first. The sync bar shows it on every page (owner 2026-12-01 review: about
 * 5 million characters per site; payments grow 12 a year per client). Browser only.
 */
let full = false
const listeners = new Set<() => void>()

/** A store's save failed. */
export function noteStorageFull() {
  if (full) return
  full = true
  listeners.forEach((l) => l())
}

export const subscribeStorageFull = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}
export const storageFullSnapshot = () => full
export const storageFullServerSnapshot = () => false
