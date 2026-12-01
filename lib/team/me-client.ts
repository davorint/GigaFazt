"use client"

import { useEffect, useState } from "react"
import { kindAllowed, type Access } from "./roles"
import type { SyncKind } from "../sync/protocol"
import { rememberAccess, rememberedAccess } from "./access-cache"

/** GET /api/interno/yo's answer: who this session is and what it reaches (status 401 = no longer signed in). */
export type Me = { status: number; member: { id: string; name: string; admin: boolean; role: string } | null; access?: Access }

let request: Promise<Me> | null = null

/**
 * One /api/interno/yo request per page load, shared by the session guard and the sync bar (each used to ask on its
 * own, and the sync bar again on every page opened: one more function call each time). A failed request isn't kept,
 * so the next caller asks again.
 */
export function fetchMe(): Promise<Me> {
  request ??= fetch("/api/interno/yo", { cache: "no-store" })
    .then(async (r) => {
      const me: Me = { status: r.status, member: null, ...(r.ok ? ((await r.json().catch(() => ({}))) as Partial<Me>) : {}) }
      if (me.access) rememberAccess(me.access)
      return me
    })
    .catch(() => {
      request = null
      return { status: 0, member: null }
    })
  return request
}

/**
 * What this session reaches: the last answer this phone got (so it works without signal), then the server's. null
 * until known: callers hide what a role may not see until then.
 */
export function useAccess(): Access | null {
  const [a, setA] = useState<Access | null>(null)
  useEffect(() => {
    let live = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the remembered answer, read once after mounting (localStorage isn't there while rendering on the server)
    setA(rememberedAccess())
    void fetchMe().then((me) => live && me.access && setA(me.access))
    return () => {
      live = false
    }
  }, [])
  return a
}

/** Whether this session sees a kind of records (técnico: no payments, owner 2026-12-01). false while unknown. */
export const useSees = (kind: SyncKind): boolean => {
  const a = useAccess()
  return !!a && kindAllowed(a, kind)
}
