"use client"

import { useTranslations } from "next-intl"
import { parseUptime } from "@/lib/wispdavor/hardware"
import type { WgView } from "@/lib/wispdavor/hardware-server"
import { duration, when } from "./format"

/** The router's place in the WireGuard tunnel (set up in WispDavor → Túnel) and its last handshake with the server. */
export function TunnelBlock({ tunnel }: { tunnel: WgView["tunnel"] }) {
  const t = useTranslations("wireguard.tunnel")
  const link = (
    // eslint-disable-next-line @next/next/no-html-link-for-pages -- another internal page: a full load (proxy.ts checks the session)
    <a href="/interno/software/wispdavor/tunel" className="inline-flex min-h-10 w-fit items-center text-sm text-foreground underline decoration-white/30 underline-offset-4">
      {t("open")}
    </a>
  )
  if (!tunnel)
    return (
      <section aria-labelledby="wg-tunnel" className="surface grid gap-3 rounded-2xl p-5">
        <h2 id="wg-tunnel" className="text-lg font-medium text-foreground">
          {t("title")}
        </h2>
        <p className="text-sm text-zinc-300">{t("out")}</p>
        {link}
      </section>
    )
  const ago = parseUptime(tunnel.handshake)
  const rows: [string, string][] = [
    [t("number"), String(tunnel.n)],
    [t("address"), tunnel.ip],
    [t("key"), tunnel.publicKey || t("noKey")],
    [t("ports"), `REST ${tunnel.restPort} · API ${tunnel.apiPort}`],
    [t("using"), tunnel.usingTunnel ? t("yes") : t("no")],
    [t("handshake"), ago !== null && tunnel.handshakeAt ? t("handshakeAgo", { ago: duration(ago), when: when(tunnel.handshakeAt) }) : t("noHandshake")],
  ]
  return (
    <section aria-labelledby="wg-tunnel" className="surface grid gap-3 rounded-2xl p-5">
      <h2 id="wg-tunnel" className="text-lg font-medium text-foreground">
        {t("title")}
      </h2>
      <dl className="grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-zinc-400">{k}</dt>
            <dd className="font-mono break-all text-zinc-100">{v}</dd>
          </div>
        ))}
      </dl>
      {link}
    </section>
  )
}
