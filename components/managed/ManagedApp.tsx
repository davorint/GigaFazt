"use client"

import { useState, useSyncExternalStore, type MouseEvent } from "react"
import { useTranslations } from "next-intl"
import { TextField } from "@/components/mikrotik/TextField"
import { QuickAdd } from "@/components/interno/QuickAdd"
import { clientLabel } from "@/lib/clients/model"
import { clientsServerSnapshot, clientsSnapshot, subscribeClients } from "@/lib/clients/store"
import { managedLabel, newManagedSite, type ManagedSite } from "@/lib/managed/model"
import { matchesSite } from "@/lib/managed/search"
import { managedStore } from "@/lib/managed/store"
import { useAccess } from "@/lib/team/me-client"
import { ManagedSheet } from "./ManagedSheet"
import { StaffVpnPanel } from "./StaffVpnPanel"

// The open site lives in the URL (?r=<id>), so the phone's back button walks back.
const subscribeUrl = (cb: () => void) => {
  window.addEventListener("popstate", cb)
  return () => window.removeEventListener("popstate", cb)
}
const readSearch = () => window.location.search
const go = (href: string) => {
  window.history.pushState(null, "", href === "?" ? window.location.pathname : `${window.location.pathname}${href}`)
  window.dispatchEvent(new PopStateEvent("popstate"))
  window.scrollTo(0, 0)
}
const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey

/** /interno/admin/redes-administradas: the managed networks, one sheet each. */
export function ManagedApp() {
  const t = useTranslations("administradas")
  const store = useSyncExternalStore(managedStore.subscribe, managedStore.snapshot, managedStore.serverSnapshot)
  const clients = useSyncExternalStore(subscribeClients, clientsSnapshot, clientsServerSnapshot).list
  const search = useSyncExternalStore(subscribeUrl, readSearch, () => "")
  const access = useAccess()
  const [q, setQ] = useState("")
  if (!store.loaded) return null
  const owner = (s: ManagedSite) => {
    const c = clients.find((x) => x.id === s.ownerClientId)
    return c ? clientLabel(c) : ""
  }
  const open = store.list.find((s) => s.id === new URLSearchParams(search).get("r"))
  if (open)
    return (
      <ManagedSheet
        t={t}
        s={open}
        isAdmin={!!access?.admin}
        onBack={(e) => {
          if (e && !plain(e)) return
          e?.preventDefault()
          go("?")
        }}
      />
    )
  const list = [...store.list].sort((a, b) => (a.status === "terminada" ? 1 : 0) - (b.status === "terminada" ? 1 : 0) || managedLabel(a).localeCompare(managedLabel(b), "es"))
  const shown = list.filter((s) => matchesSite(s, owner(s), q))
  return (
    <div className="mt-6 grid gap-6">
      <QuickAdd
        title={t("list.add")}
        submit={t("list.addSubmit")}
        fields={[{ key: "name", label: t("list.addName"), required: true, placeholder: t("list.addPlaceholder") }]}
        onAdd={(v) => {
          const s = newManagedSite({ name: v.name.trim().slice(0, 200), start: new Date().toISOString().slice(0, 10) })
          managedStore.save(s)
          go(`?r=${s.id}`)
        }}
      />
      {store.list.length > 0 && <TextField label={t("list.search")} hint={t("list.searchHint")} value={q} onChange={setQ} />}
      {store.list.length === 0 ? (
        <p className="text-sm text-zinc-400">{t("list.empty")}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-zinc-400">{t("list.none")}</p>
      ) : (
        <ul className="grid gap-2">
          {shown.map((s) => (
            <li key={s.id}>
              <a
                href={`?r=${s.id}`}
                onClick={(e) => {
                  if (!plain(e)) return
                  e.preventDefault()
                  go(`?r=${s.id}`)
                }}
                className="grid gap-1 rounded-xl border border-white/10 p-3 outline-none hover:bg-white/[0.03] focus-visible:ring-3 focus-visible:ring-ring/50 sm:p-4"
              >
                <span className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-base font-medium text-foreground">{managedLabel(s)}</span>
                  <span className="font-mono text-xs text-zinc-400">{t(`statuses.${s.status}`)}</span>
                </span>
                <span className="text-sm text-zinc-300">
                  {owner(s) || t("list.noOwner")} · {t("list.devices", { n: s.devices.filter((d) => d.status === "activo").length })}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {access?.admin && <StaffVpnPanel t={t} />}
    </div>
  )
}
