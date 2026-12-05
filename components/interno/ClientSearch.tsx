"use client"

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"
import { clientsServerSnapshot, clientsSnapshot, subscribeClients } from "@/lib/clients/store"
import { searchClients } from "@/lib/clients/search"
import { useAccess } from "@/lib/team/me-client"

export type SearchCopy = { label: string; hint: string; none: string; loading: string; more: string }
const MAX = 8

/**
 * The client search in the menu (owner, 2026-12-05): on every page with the menu, "/" jumps to it; it searches the
 * clients on this phone (what Clientes syncs) and opens the one picked in Clientes. Not shown to roles without
 * clients (técnico).
 */
export function ClientSearch({ copy }: { copy: SearchCopy }) {
  const id = useId()
  const access = useAccess()
  const box = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState("")
  const store = useSyncExternalStore(subscribeClients, clientsSnapshot, clientsServerSnapshot)
  const allowed = !!access && (access.admin || access.role !== "tecnico")
  useEffect(() => {
    if (!allowed) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return
      e.preventDefault()
      box.current?.focus()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [allowed])
  if (!allowed) return null
  const hits = q.trim() ? searchClients(store.list, q, MAX + 1) : []
  return (
    <div role="search" className="relative mt-4">
      <label htmlFor={`${id}-q`} className="sr-only">
        {copy.label}
      </label>
      <input
        ref={box}
        id={`${id}-q`}
        type="search"
        value={q}
        autoComplete="off"
        spellCheck={false}
        placeholder={copy.label}
        aria-describedby={`${id}-h`}
        aria-controls={q.trim() ? `${id}-r` : undefined}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setQ("")
          if (e.key === "ArrowDown") {
            e.preventDefault()
            document.getElementById(`${id}-r`)?.querySelector("a")?.focus()
          }
        }}
        className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-base text-foreground outline-none placeholder:text-zinc-400 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
      />
      <p id={`${id}-h`} className="sr-only">
        {copy.hint}
      </p>
      {q.trim() && (
        <div id={`${id}-r`} aria-live="polite" className="mt-1 rounded-xl border border-white/10 bg-background p-1 shadow-lg sm:absolute sm:inset-x-0 sm:z-30">
          {!store.loaded ? (
            <p className="px-3 py-2 text-sm text-zinc-400">{copy.loading}</p>
          ) : hits.length ? (
            <ul
              className="grid"
              onKeyDown={(e) => {
                if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
                e.preventDefault()
                const links = [...e.currentTarget.querySelectorAll("a")]
                const i = links.indexOf(document.activeElement as HTMLAnchorElement)
                const next = e.key === "ArrowDown" ? links[i + 1] : i <= 0 ? null : links[i - 1]
                if (next) next.focus()
                else if (e.key === "ArrowUp") box.current?.focus()
              }}
            >
              {hits.slice(0, MAX).map((c) => (
                <li key={c.id}>
                  <a href={`/interno/admin/clientes?c=${c.id}`} className="grid min-h-11 content-center rounded-lg px-3 py-1.5 text-sm outline-none hover:bg-white/5 focus-visible:bg-white/10 focus-visible:ring-3 focus-visible:ring-ring/50">
                    <span className="text-zinc-100">{c.name || "—"}</span>
                    <span className="text-xs text-zinc-400">{[[c.building, c.tower, c.apartment].filter(Boolean).join(" · "), c.whatsapp || c.phone, c.services.map((s) => s.plan).filter(Boolean).join(" + ")].filter(Boolean).join(" · ")}</span>
                  </a>
                </li>
              ))}
              {hits.length > MAX && <li className="px-3 py-1.5 text-xs text-zinc-400">{copy.more.replace("{n}", String(MAX))}</li>}
            </ul>
          ) : (
            <p className="px-3 py-2 text-sm text-zinc-400">{copy.none}</p>
          )}
        </div>
      )}
    </div>
  )
}
