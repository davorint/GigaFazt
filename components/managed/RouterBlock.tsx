"use client"

import Link from "next/link"
import { useState } from "react"
import { CopyButton } from "@/components/mikrotik/CopyButton"
import { SheetBlock } from "@/components/sites/SheetBlock"
import type { ManagedSite } from "@/lib/managed/model"
import { NOTE, SMALL, when, type Live, type T, jsonHeaders } from "./ui"

type Made = { agent: string; tunnel: string }

/** GigaFazt's edge MikroTik at the site: create it (admins), its scripts, whether it reports. */
export function RouterBlock({ t, s, live, isAdmin, reload }: { t: T; s: ManagedSite; live: Live | null; isAdmin: boolean; reload: () => void }) {
  const [made, setMade] = useState<Made | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const r = live?.router ?? null
  const create = async () => {
    setBusy(true)
    setError("")
    try {
      const res = await fetch("/api/interno/administradas/router", { method: "POST", headers: jsonHeaders(), body: JSON.stringify({ sitio: s.id }) })
      const b = (await res.json()) as { agent?: string; tunnel?: string; error?: string }
      if (!res.ok || !b.agent) throw new Error(b.error ?? String(res.status))
      setMade({ agent: b.agent, tunnel: b.tunnel ?? "" })
      reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : "error")
    }
    setBusy(false)
  }
  const script = (title: string, text: string) => (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-zinc-200">{title}</p>
        <CopyButton text={text} label={t("sheet.copy")} done={t("sheet.copied")} />
      </div>
      <pre className="max-h-64 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs whitespace-pre-wrap text-zinc-200">{text}</pre>
    </div>
  )
  return (
    <SheetBlock id="router" title={t("router.title")}>
      <p className="text-sm text-zinc-400">{t("router.lead")}</p>
      {live &&
        (r ? (
          <p className={`${NOTE} ${r.online ? "text-emerald-300" : "text-amber-200"}`}>
            {r.lastSeenAt ? (r.online ? t("router.online", { when: when(r.lastSeenAt) }) : t("router.silent", { when: when(r.lastSeenAt) })) : t("router.never")}
            {r.n !== null ? ` · ${t("router.tunnel", { ip: r.n + 1 })}` : ""}
            {" · "}
            <Link prefetch={false} href="/interno/equipos-telecom/wireguard" className="underline underline-offset-4 hover:text-foreground">
              {t("router.wireguardLink")}
            </Link>
          </p>
        ) : (
          <div className="grid gap-2">
            <p className={NOTE}>{t("router.none")}</p>
            {isAdmin && live.canReveal ? (
              <button type="button" className={SMALL} disabled={busy} onClick={() => void create()}>
                {busy ? t("router.creating") : t("router.create")}
              </button>
            ) : (
              <p className={NOTE}>{t("router.adminOnly")}</p>
            )}
          </div>
        ))}
      {error && (
        <p role="alert" className="text-xs text-red-200">
          {error}
        </p>
      )}
      {made && script(t("router.agentTitle"), made.agent)}
      {made && made.tunnel && script(t("router.tunnelTitle"), made.tunnel)}
      {live?.access && script(t("router.accessTitle"), live.access)}
      {(made || live?.access) && <p className="text-xs text-zinc-300">{t("router.serverNote")}</p>}
      <p className="text-xs text-zinc-400">
        {t("router.configNote")}{" "}
        <Link prefetch={false} href="/interno/equipos-telecom/mikrotik/scripts" className="inline-flex min-h-10 items-center underline underline-offset-4 hover:text-foreground">
          {t("router.configLink")}
        </Link>{" "}
        ·{" "}
        <Link prefetch={false} href="/interno/software/wispdavor/tunel" className="inline-flex min-h-10 items-center underline underline-offset-4 hover:text-foreground">
          {t("router.tunnelLink")}
        </Link>
      </p>
    </SheetBlock>
  )
}
