/**
 * Roles (WispDavor phase 14, owner 2026-11-22: "do all"): until now everyone on the team had the same access. Each team
 * account now has a role; admins (the existing `admin` flag) reach everything. The shared team password counts as an
 * admin while no team account exists (nobody can be told apart then), as before.
 *
 * - oficina: everything except managing accounts and the activity log (the default; what everyone had before).
 * - tecnico: only Instalaciones, the jobs admins assigned to them (owner 2026-12-01: "his job is only to install what
 *   is previously assigned by the admins… he only needs to see the instalaciones tab, nothing else"): the installations
 *   and the network part of their buildings; nothing else (no clients, payments, agenda, stock or other pages).
 * - cobranza: collections: clients, payments, receivables, reports, agenda, Alta and WispDavor's money pages.
 *   No stock, tools, payables, contracts or network control.
 *
 * Enforced on the server (sync kinds and API areas); pages a role can't open show "Sin acceso" and leave the menu.
 */
import type { SyncKind } from "../sync/protocol"

export const ROLES = ["oficina", "tecnico", "cobranza"] as const
export type Role = (typeof ROLES)[number]
export const DEFAULT_ROLE: Role = "oficina"

export const decodeRole = (v: unknown): Role => (ROLES as readonly unknown[]).includes(v) ? (v as Role) : DEFAULT_ROLE

/** Who is asking: an admin reaches everything; otherwise its role decides. */
export type Access = { admin: boolean; role: Role }

const TECH_KINDS: SyncKind[] = ["instalaciones", "sites"]
const COBRANZA_KINDS: SyncKind[] = ["clients", "sites", "reports", "payments", "notes", "agenda", "porcobrar", "ajustes"]

/**
 * Kinds a role reads but doesn't change: cobranza sees deployments (a client's building) but doesn't edit them (its
 * pages don't; review 2026-12-01). Técnico used to read payments; owner 2026-12-01: not at all.
 */
const READ_ONLY: Record<Exclude<Role, "oficina">, SyncKind[]> = { tecnico: [], cobranza: ["sites"] }

/** The kinds of records a session may sync (read; see kindWritable for changes). */
export function kindAllowed(a: Access, kind: SyncKind): boolean {
  if (a.admin || a.role === "oficina") return true
  return [...(a.role === "tecnico" ? TECH_KINDS : COBRANZA_KINDS), ...READ_ONLY[a.role]].includes(kind)
}

/** The kinds a session may change. */
export function kindWritable(a: Access, kind: SyncKind): boolean {
  if (a.admin) return true
  // Ajustes change what a client owes: admins only (owner, 2026-12-02); Oficina and Cobranza read them.
  if (kind === "ajustes") return false
  if (a.role === "oficina") return true
  return kindAllowed(a, kind) && !READ_ONLY[a.role].includes(kind)
}

/** Server areas beyond the synced records. */
/** installs: Instalaciones' readings and body-cam videos (técnico and oficina). */
/** managed: Redes administradas' server routes (admins and Oficina; owner 2026-12-05). */
export type Area = "whatsapp" | "payments" | "portal" | "files" | "backup" | "weekly" | "team" | "activity" | "installs" | "managed"

export function areaAllowed(a: Access, area: Area): boolean {
  if (a.admin) return true
  if (area === "team" || area === "activity") return false
  if (a.role === "oficina") return true
  if (a.role === "cobranza") return area === "whatsapp" || area === "payments" || area === "portal"
  return area === "installs"
}

/** Admin-only pages (Usuarios y accesos opens for everyone: each person changes their own password there). */
const ADMIN_PAGES = ["/interno/admin/actividad", "/interno/equipos-telecom/pruebas"]

/** Pages (path prefixes under /interno) each role can open; "/interno" alone is the home page. */
const PAGES: Record<Exclude<Role, "oficina">, string[]> = {
  tecnico: ["/interno/instalaciones"],
  cobranza: [
    "/interno/admin/notas",
    "/interno/admin/agenda",
    "/interno/admin/clientes",
    "/interno/admin/reportes_clientes",
    "/interno/admin/cuentas-por-cobrar",
    "/interno/software/wispdavor/alta",
    "/interno/software/wispdavor/cortes",
    "/interno/software/wispdavor/portal",
    "/interno/software/wispdavor/avisos",
    "/interno/software/wispdavor/mapa",
    "/interno/software/wispdavor/pagos",
    "/interno/software/wispdavor/facturas",
    "/interno/software/wispdavor/cobranza",
    "/interno/software/wispdavor/contrato",
    // Read only (the API refuses its changes): to answer a client about an outage.
    "/interno/software/wispdavor/incidentes",
    "/interno/guias",
  ],
}
/** Hubs every role opens (they list what's inside; each page inside is checked on its own). */
const HUBS = ["/interno", "/interno/admin", "/interno/admin/usuarios", "/interno/software", "/interno/software/wispdavor", "/interno/entrar"]

const strip = (p: string) => p.replace(/^\/[a-z]{2}(?=\/interno)/, "").replace(/\/+$/, "").toLowerCase() || "/"
const under = (p: string, prefix: string) => p === prefix || p.startsWith(`${prefix}/`)

/** A técnico's other pages: signing in and changing their own password. */
const TECH_ALSO = ["/interno/admin/usuarios", "/interno/entrar"]

/** Where a técnico lands (the home page and every other page send them here). */
export const TECH_HOME = "/interno/instalaciones"

export function pageAllowed(a: Access, path: string): boolean {
  const p = strip(path)
  if (a.admin) return true
  if (ADMIN_PAGES.some((x) => under(p, x))) return false
  if (a.role === "oficina") return true
  if (a.role === "tecnico") return TECH_ALSO.includes(p) || PAGES.tecnico.some((x) => under(p, x))
  if (HUBS.includes(p)) return true
  return PAGES[a.role].some((x) => under(p, x))
}

/**
 * The API a técnico may call (review 2026-12-01; enforced in lib/internal-api.ts): syncing (its kinds only), who they
 * are, their password, signing out, Instalaciones (readings, videos, limits) and the meter photos it shows.
 */
const TECH_API = ["/api/interno/sync", "/api/interno/yo", "/api/interno/equipo", "/api/interno/salir", "/api/interno/instalaciones", "/api/interno/campo"]

export function apiAllowed(a: Access, path: string, method = "GET"): boolean {
  if (a.admin || a.role !== "tecnico") return true
  const p = path.replace(/\/+$/, "")
  // Field files: only viewing one (a meter photo); not uploading others or deleting.
  if (p === "/api/interno/campo" || p.startsWith("/api/interno/campo/")) return method === "GET" && p !== "/api/interno/campo"
  return TECH_API.some((x) => p === x || p.startsWith(x + "/"))
}
