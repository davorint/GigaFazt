/**
 * Instalaciones (owner, 2026-11-28): an installation job, for the installers. A new apartment, a new tower or capacity
 * added to a tower already served; each job measures the connection points of the deployment's optical tree it
 * touches (lib/optical/tree.ts) with a photo of the power meter and the dBm typed in. The photo is evidence and record
 * for when a problem shows up, and keeps the installer accountable.
 *
 * The job is a light synced record (kind "instalaciones"). Its readings are not here: they live in an append-only
 * table (install_readings, POST /api/interno/instalaciones/lectura) so nobody can change a number after sending it; a
 * correction is a new reading that names the one it replaces. `decodeInstallation` never throws.
 */
import { newId } from "../survey/id"
import { apartmentPoints, pointsOf, towerNodes, type Point } from "../optical/tree"
import type { Site } from "../sites/model"

export const INSTALL_TYPES = ["departamento", "torre", "capacidad"] as const
export type InstallType = (typeof INSTALL_TYPES)[number]
export const INSTALL_STATUSES = ["abierta", "terminada"] as const
export type InstallStatus = (typeof INSTALL_STATUSES)[number]

export type Installation = {
  id: string
  type: InstallType
  siteId: string
  towerId: string
  /** departamento: the apartment as written ("302", "PB"). */
  apartment: string
  /** The client and internet service it's for (departamento; "" = not linked). */
  clientId: string
  serviceId: string
  /** The Agenda appointment it came from ("" = none). */
  appointmentId: string
  /** Who did it (team names, as Agenda writes them). */
  installers: string[]
  /** YYYY-MM-DD. */
  date: string
  status: InstallStatus
  /** torre / capacidad: the elements this job built (departamento: none, its points come from the apartment). */
  nodeIds: string[]
  notes: string
  createdBy: string
  closedAt: string
  closedBy: string
  updatedAt: string
}

export function newInstallation(p: Partial<Installation> = {}): Installation {
  return {
    id: newId(),
    type: "departamento",
    siteId: "",
    towerId: "",
    apartment: "",
    clientId: "",
    serviceId: "",
    appointmentId: "",
    installers: [],
    date: "",
    status: "abierta",
    nodeIds: [],
    notes: "",
    createdBy: "",
    closedAt: "",
    closedBy: "",
    updatedAt: new Date().toISOString(),
    ...p,
  }
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v)
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "")
const ID = /^[\w-]{6,64}$/
const ref = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : "")
const pick = <T extends string>(list: readonly T[], v: unknown, d: T): T => ((list as readonly unknown[]).includes(v) ? (v as T) : d)
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "")
const iso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 40) : "")

const fold = (x: string) => x.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase()

/** A job assigned to this person: their name is one of its installers (accents and case aside). */
export const assignedTo = (job: Pick<Installation, "installers">, name: string) => !!fold(name) && job.installers.some((x) => fold(x) === fold(name))

/**
 * A técnico's save of an assigned job (owner 2026-12-01: admins assign, the técnico installs): its progress goes through
 * (finished or reopened, notes, which elements were built), what was assigned stays as the database has it (`cur`).
 */
export function keepAssignment(next: Installation, cur: Installation): Installation {
  return { ...cur, status: next.status, closedAt: next.closedAt, closedBy: next.closedBy, notes: next.notes, nodeIds: next.nodeIds, updatedAt: next.updatedAt }
}

export function decodeInstallation(v: unknown): Installation | null {
  if (!isObj(v)) return null
  return {
    id: ref(v.id) || newId(),
    type: pick(INSTALL_TYPES, v.type, "departamento"),
    siteId: ref(v.siteId),
    towerId: ref(v.towerId),
    apartment: str(v.apartment, 20).trim(),
    clientId: ref(v.clientId),
    serviceId: ref(v.serviceId),
    appointmentId: ref(v.appointmentId),
    installers: Array.isArray(v.installers) ? [...new Set(v.installers.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, 100)).filter(Boolean))].slice(0, 10) : [],
    date: date(v.date),
    status: pick(INSTALL_STATUSES, v.status, "abierta"),
    nodeIds: Array.isArray(v.nodeIds) ? [...new Set(v.nodeIds.map(ref).filter(Boolean))].slice(0, 500) : [],
    notes: str(v.notes, 4000),
    createdBy: str(v.createdBy, 100),
    closedAt: iso(v.closedAt),
    closedBy: str(v.closedBy, 100),
    updatedAt: iso(v.updatedAt),
  }
}

/** The points this job measures, from the deployment's tree as it is now. */
export function jobPoints(job: Installation, site: Site | undefined): Point[] {
  if (!site) return []
  if (job.type === "departamento") return apartmentPoints(site, job.towerId, job.apartment)
  const ids = job.type === "torre" ? [...new Set([...towerNodes(site, job.towerId), ...job.nodeIds])] : job.nodeIds
  return pointsOf(site, ids)
}

export const installLabel = (j: Installation, siteName = "") => [siteName, j.type === "departamento" ? j.apartment || "—" : j.type, j.date || "—"].filter(Boolean).join(" · ")
