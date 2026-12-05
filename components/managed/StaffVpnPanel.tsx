"use client"

import { useCallback, useEffect, useState } from "react"
import { CopyButton } from "@/components/mikrotik/CopyButton"
import { TextField } from "@/components/mikrotik/TextField"
import { ConfirmRemove } from "@/components/sites/ConfirmRemove"
import { staffIp, wgConfig } from "@/lib/managed/access"
import type { TunnelSettings } from "@/lib/wispdavor/tunnel"
import { ITEM, NOTE, SMALL, when, type T, jsonHeaders } from "./ui"

type Peer = { id: string; name: string; n: number; publicKey: string; createdAt: string; createdBy: string; revoked: boolean }
type Server = { host: string; publicKey: string; port: number; kind: TunnelSettings["server"] }

const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)))

/** A WireGuard key pair made in this browser (X25519, WebCrypto): the private key never leaves it. */
async function makeKeys(): Promise<{ privateKey: string; publicKey: string } | null> {
  try {
    const pair = (await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"])) as CryptoKeyPair
    const pub = await crypto.subtle.exportKey("raw", pair.publicKey)
    // PKCS#8 of an X25519 key: a fixed 16-byte header, then the 32-byte private key.
    const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey)
    if (pkcs8.byteLength !== 48 || pub.byteLength !== 32) return null
    return { privateKey: b64(pkcs8.slice(pkcs8.byteLength - 32)), publicKey: b64(pub) }
  } catch {
    return null
  }
}

/** Admins' devices on the VPN (10.77.1.n): add one (config + QR shown once), list, remove. Admins only. */
export function StaffVpnPanel({ t }: { t: T }) {
  const [peers, setPeers] = useState<Peer[]>([])
  const [server, setServer] = useState<Server | null>(null)
  const [name, setName] = useState("")
  const [pasted, setPasted] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [made, setMade] = useState<{ config: string; qr: string; name: string } | null>(null)
  const [revoked, setRevoked] = useState("")
  const load = useCallback(async () => {
    const r = await fetch("/api/interno/administradas/vpn", { cache: "no-store" }).catch(() => null)
    if (!r?.ok) return
    const b = (await r.json()) as { peers: Peer[]; server: Server }
    setPeers(b.peers)
    setServer(b.server)
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the list is read once when the panel shows
    void load()
  }, [load])
  const ready = !!server && server.kind === "routeros" && !!server.host && !!server.publicKey
  const add = async () => {
    setBusy(true)
    setError("")
    setMade(null)
    const keys = pasted.trim() ? null : await makeKeys()
    const publicKey = pasted.trim() || keys?.publicKey
    if (!publicKey) {
      setError(t("vpn.noCrypto"))
      setBusy(false)
      return
    }
    const r = await fetch("/api/interno/administradas/vpn", { method: "POST", headers: jsonHeaders(), body: JSON.stringify({ action: "add", name: name.trim(), publicKey }) }).catch(() => null)
    const b = r ? ((await r.json().catch(() => ({}))) as { peer?: Peer; error?: string }) : { error: "sin conexión" }
    if (!r?.ok || !b.peer) {
      setError(t("vpn.error", { error: b.error ?? "error" }))
      setBusy(false)
      return
    }
    if (keys && server) {
      const config = wgConfig(keys.privateKey, b.peer.n, { host: server.host, publicKey: server.publicKey, port: server.port, server: server.kind })
      const { renderSVG } = await import("uqr")
      setMade({ config, qr: renderSVG(config), name: b.peer.name })
    }
    setName("")
    setPasted("")
    setBusy(false)
    void load()
  }
  const download = () => {
    if (!made) return
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([made.config], { type: "text/plain" }))
    a.download = `gigafazt-${made.name.replace(/[^\w-]+/g, "-").toLowerCase() || "vpn"}.conf`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <section aria-labelledby="vpn-title" className="grid gap-3 rounded-xl border border-white/10 p-3 sm:p-4">
      <h2 id="vpn-title" className="text-base font-medium text-foreground">
        {t("vpn.title")}
      </h2>
      <p className="text-sm text-zinc-400">{t("vpn.lead")}</p>
      {!ready && <p className="text-sm text-amber-200">{t("vpn.noServer")}</p>}
      {ready && (
        <div className="grid gap-2 sm:grid-cols-2">
          <TextField label={t("vpn.name")} hint={t("vpn.namePlaceholder")} value={name} onChange={(v) => setName(v.slice(0, 60))} />
          <TextField label={t("vpn.publicKey")} hint={t("vpn.pasteKey")} value={pasted} onChange={(v) => setPasted(v.trim().slice(0, 60))} />
          <button type="button" className={SMALL} disabled={busy || !name.trim()} onClick={() => void add()}>
            {busy ? t("vpn.adding") : t("vpn.add")}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
      {made && (
        <div className="grid gap-2 rounded-lg border border-emerald-400/30 p-3">
          <p className="text-sm text-zinc-100">{t("vpn.config")}</p>
          <pre className="overflow-auto rounded bg-zinc-950 p-3 font-mono text-xs whitespace-pre-wrap text-zinc-200">{made.config}</pre>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={made.config} label={t("sheet.copy")} done={t("sheet.copied")} />
            <button type="button" className={SMALL} onClick={download}>
              {t("vpn.download")}
            </button>
          </div>
          <p className="text-xs text-zinc-300">{t("vpn.qr")}</p>
          {/* The QR is generated here from the config text (uqr): no outside service, nothing stored. */}
          <div role="img" aria-label={t("vpn.qr")} className="w-56 max-w-full rounded bg-white p-2" dangerouslySetInnerHTML={{ __html: made.qr }} />
          <p className="text-xs text-amber-200">{t("vpn.after")}</p>
        </div>
      )}
      {revoked && (
        <div role="status" className="grid gap-2 rounded-lg border border-amber-400/30 p-3">
          <p className="text-sm text-amber-100">{t("vpn.revokedNote")}</p>
          <pre className="overflow-auto rounded bg-zinc-950 p-3 font-mono text-xs whitespace-pre-wrap text-zinc-200">{revoked}</pre>
          <CopyButton text={revoked} label={t("sheet.copy")} done={t("sheet.copied")} />
        </div>
      )}
      <h3 className="text-sm font-medium text-zinc-200">{t("vpn.list")}</h3>
      {peers.length === 0 && <p className={NOTE}>{t("vpn.none")}</p>}
      <ul className="grid gap-2">
        {peers.map((p) => (
          <li key={p.id} className={ITEM}>
            <p className="text-sm text-zinc-100">
              {p.name} · <span className="font-mono">{staffIp(p.n)}</span> {p.revoked && <span className={NOTE}>({t("vpn.revoked")})</span>}
            </p>
            <p className={NOTE}>
              {p.createdBy} · {when(p.createdAt)}
            </p>
            {!p.revoked && (
              <ConfirmRemove
                label={t("vpn.revoke")}
                question={t("vpn.revokeQuestion")}
                onRemove={() =>
                  void fetch("/api/interno/administradas/vpn", { method: "POST", headers: jsonHeaders(), body: JSON.stringify({ action: "revoke", id: p.id }) }).then(
                    // Revoking here takes it out of the next server script; until that is pasted the device still connects (review 2026-12-05).
                    () => {
                      setRevoked(`/interface wireguard peers remove [find where public-key="${p.publicKey}"]`)
                      void load()
                    },
                    () => undefined
                  )
                }
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
