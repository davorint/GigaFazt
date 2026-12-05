/**
 * Passwords kept by the site (router access, managed networks' logins): AES-256-GCM under ROUTER_CRED_KEY, set on the
 * host only and never changed (every saved password depends on it). Format `v1:<iv>:<tag>:<ciphertext>` (base64).
 * Server code only: nothing sealed or opened here is ever logged.
 */
import "server-only"
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"

const key = () => {
  const k = (process.env.ROUTER_CRED_KEY ?? "").trim()
  return k ? createHash("sha256").update(k).digest() : null
}
export const credKeySet = () => key() !== null

export function seal(plain: string): string {
  const k = key()
  if (!k) throw new Error("no-key")
  const iv = randomBytes(12)
  const c = createCipheriv("aes-256-gcm", k, iv)
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()])
  return `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${ct.toString("base64")}`
}

/** "" when it can't be read: no key, another key, or changed bytes. */
export function open(sealed: string): string {
  const k = key()
  const [v, iv, tag, ct] = sealed.split(":")
  if (!k || v !== "v1" || !iv || !tag || !ct) return ""
  try {
    const d = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64"))
    d.setAuthTag(Buffer.from(tag, "base64"))
    return Buffer.concat([d.update(Buffer.from(ct, "base64")), d.final()]).toString("utf8")
  } catch {
    return ""
  }
}
