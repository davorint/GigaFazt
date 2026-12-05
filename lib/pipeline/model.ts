/**
 * Ventas (owner, 2026-12-05): the buildings we're after and the business opportunities.
 *
 * Buildings (kind "prospectos"): a prospect's stage moves by itself as things happen (owner: "mostly automatic"):
 * prospecto → levantamiento (a survey linked) → propuesta (the survey's proposal printed, or marked sent) → acuerdo (the
 * survey says the agreement is approved) → despliegue (it became a deployment) → activo (the deployment has a client
 * with an active service); "perdido" is set by hand with a reason.
 *
 * Business (kind "oportunidades"): Nuevo → Contactado → Propuesta → Negociación → Ganado / Perdido, moved by hand, with a
 * monthly and/or one-time value and a follow-up date. Briefs from /empresas arrive as Nuevo (source "web").
 * Follow-ups due today or earlier show on Hoy.
 */
import { clientStatus, type Client } from "../clients/model"
import type { Site } from "../sites/model"
import { newId } from "../survey/id"
import type { Survey } from "../survey/model"

export const BUILDING_STAGES = ["prospecto", "levantamiento", "propuesta", "acuerdo", "despliegue", "activo", "perdido"] as const
export type BuildingStage = (typeof BUILDING_STAGES)[number]
export const OPP_STAGES = ["nuevo", "contactado", "propuesta", "negociacion", "ganado", "perdido"] as const
export type OppStage = (typeof OPP_STAGES)[number]
export const OPP_NEEDS = ["internet", "proyecto", "ambos", "otro"] as const
export type OppNeed = (typeof OPP_NEEDS)[number]

export type Prospect = {
  id: string
  name: string
  address: string
  municipality: string
  apartments: number | null
  contactName: string
  contactRole: string
  contactPhone: string
  /** How we heard of it (a referral, walking by, the administrator called…). */
  source: string
  /** YYYY-MM-DD, "" = none. */
  followUp: string
  notes: string
  /** The survey (Levantamiento) of this building, "" = none yet. */
  surveyId: string
  /** A deployment linked directly (an existing building), "" = through the survey or none. */
  siteId: string
  /** When the proposal was printed or marked sent ("" = not yet). */
  proposalAt: string
  lost: boolean
  lostReason: string
  by: string
  createdAt: string
  updatedAt: string
}

export type Opportunity = {
  id: string
  company: string
  contactName: string
  phone: string
  email: string
  need: OppNeed
  /** What they asked for (a web brief's summary, or the team's notes of the call). */
  detail: string
  monthly: number | null
  oneTime: number | null
  stage: OppStage
  followUp: string
  lostReason: string
  source: "equipo" | "web"
  notes: string
  by: string
  createdAt: string
  updatedAt: string
}

export const newProspect = (p: Partial<Prospect> = {}): Prospect => ({
  id: newId(),
  name: "",
  address: "",
  municipality: "",
  apartments: null,
  contactName: "",
  contactRole: "",
  contactPhone: "",
  source: "",
  followUp: "",
  notes: "",
  surveyId: "",
  siteId: "",
  proposalAt: "",
  lost: false,
  lostReason: "",
  by: "",
  createdAt: new Date().toISOString(),
  updatedAt: "",
  ...p,
})

export const newOpportunity = (p: Partial<Opportunity> = {}): Opportunity => ({
  id: newId(),
  company: "",
  contactName: "",
  phone: "",
  email: "",
  need: "internet",
  detail: "",
  monthly: null,
  oneTime: null,
  stage: "nuevo",
  followUp: "",
  lostReason: "",
  source: "equipo",
  notes: "",
  by: "",
  createdAt: new Date().toISOString(),
  updatedAt: "",
  ...p,
})

const obj = (v: unknown) => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "")
const ref = (v: unknown) => (typeof v === "string" && /^[\w-]{1,64}$/.test(v) ? v : "")
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "")
const money = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e8 ? Math.round(v * 100) / 100 : null)
const pick = <T extends string>(list: readonly T[], v: unknown, d: T): T => ((list as readonly unknown[]).includes(v) ? (v as T) : d)

export function decodeProspect(v: unknown): Prospect | null {
  const o = obj(v)
  if (!o) return null
  const apartments = typeof o.apartments === "number" && Number.isInteger(o.apartments) && o.apartments > 0 && o.apartments <= 100000 ? o.apartments : null
  return {
    id: ref(o.id) || newId(),
    name: s(o.name, 160),
    address: s(o.address, 300),
    municipality: s(o.municipality, 120),
    apartments,
    contactName: s(o.contactName, 120),
    contactRole: s(o.contactRole, 80),
    contactPhone: s(o.contactPhone, 40),
    source: s(o.source, 160),
    followUp: day(o.followUp),
    notes: s(o.notes, 4000),
    surveyId: ref(o.surveyId),
    siteId: ref(o.siteId),
    proposalAt: s(o.proposalAt, 40),
    lost: o.lost === true,
    lostReason: s(o.lostReason, 300),
    by: s(o.by, 60),
    createdAt: s(o.createdAt, 40),
    updatedAt: s(o.updatedAt, 40),
  }
}

export function decodeOpportunity(v: unknown): Opportunity | null {
  const o = obj(v)
  if (!o) return null
  return {
    id: ref(o.id) || newId(),
    company: s(o.company, 160),
    contactName: s(o.contactName, 120),
    phone: s(o.phone, 40),
    email: s(o.email, 160),
    need: pick(OPP_NEEDS, o.need, "otro"),
    detail: s(o.detail, 4000),
    monthly: money(o.monthly),
    oneTime: money(o.oneTime),
    stage: pick(OPP_STAGES, o.stage, "nuevo"),
    followUp: day(o.followUp),
    lostReason: s(o.lostReason, 300),
    source: o.source === "web" ? "web" : "equipo",
    notes: s(o.notes, 4000),
    by: s(o.by, 60),
    createdAt: s(o.createdAt, 40),
    updatedAt: s(o.updatedAt, 40),
  }
}

/** The survey and deployment a prospect leads to (the survey's deployment when it became one). */
export function linksOf(p: Prospect, surveys: Survey[], sites: Site[]): { survey: Survey | null; site: Site | null } {
  const survey = (p.surveyId && surveys.find((x) => x.id === p.surveyId)) || null
  const siteId = p.siteId || survey?.siteId || ""
  return { survey, site: (siteId && sites.find((x) => x.id === siteId)) || null }
}

/** Where a building stands, from what happened (see the header). */
export function buildingStage(p: Prospect, surveys: Survey[], sites: Site[], clients: Client[]): BuildingStage {
  if (p.lost) return "perdido"
  const { survey, site } = linksOf(p, surveys, sites)
  if (site) return clients.some((c) => c.siteId === site.id && clientStatus(c) === "activo") ? "activo" : "despliegue"
  if (survey?.permits.agreement === "si") return "acuerdo"
  if (p.proposalAt) return "propuesta"
  if (survey) return "levantamiento"
  return "prospecto"
}

export const oppOpen = (o: Opportunity) => o.stage !== "ganado" && o.stage !== "perdido"

/** Follow-ups due (today or before) of what's still open. */
export function dueFollowUps(prospects: Prospect[], opps: Opportunity[], today: string, stageOf: (p: Prospect) => BuildingStage): { prospects: Prospect[]; opps: Opportunity[] } {
  return {
    prospects: prospects.filter((p) => p.followUp && p.followUp <= today && !["activo", "perdido"].includes(stageOf(p))),
    opps: opps.filter((o) => o.followUp && o.followUp <= today && oppOpen(o)),
  }
}

/** The open pipeline's value: monthly and one-time sums of the opportunities not won or lost. */
export const pipelineValue = (opps: Opportunity[]) => opps.filter(oppOpen).reduce((a, o) => ({ monthly: a.monthly + (o.monthly ?? 0), oneTime: a.oneTime + (o.oneTime ?? 0) }), { monthly: 0, oneTime: 0 })
