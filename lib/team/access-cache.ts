/**
 * The last access this phone was told (GET /api/interno/yo), kept in localStorage so it holds without signal: the screens
 * hide what the role may not see (lib/team/me-client.ts) and the sync skips the kinds it can't reach (lib/sync/engine.ts).
 * Browser only.
 */
import type { Access } from "./roles"

const KEY = "gigafazt-acceso"

export function rememberAccess(a: Access) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(a))
  } catch {
    // No storage: the next page asks again.
  }
}

export function rememberedAccess(): Access | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Partial<Access> | null
    return v && typeof v.admin === "boolean" && typeof v.role === "string" ? (v as Access) : null
  } catch {
    return null
  }
}
