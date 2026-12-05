/**
 * Files on a managed network's change log (config exports, screenshots, reports): what contracts keep (PDF, JPEG, PNG,
 * WebP) plus plain text (.rsc, .txt, .cfg, .conf exports), read from the bytes, at most MAX_BYTES. Exports may hold
 * passwords in clear: the team uploads, only admins download (lib/managed/files-server.ts).
 */
import { MAX_BYTES, sniffMime } from "../contracts/files"

export { MAX_BYTES }
export type ManagedMime = NonNullable<ReturnType<typeof sniffMime>> | "text/plain"

/** The file's type, or null when it isn't one we keep (text = valid UTF-8 without NUL bytes). */
export function sniffManagedMime(b: Uint8Array): ManagedMime | null {
  if (!b.length) return null
  const known = sniffMime(b)
  if (known) return known
  if (b.includes(0)) return null
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(b)
    return "text/plain"
  } catch {
    return null
  }
}
