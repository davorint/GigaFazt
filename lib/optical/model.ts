/**
 * The optical network of a deployment (owner, 2026-11-28: "each installation uses a different connection, splitter, etc
 * configuration. That configuration should be entered in the deployments section, so that all the sections are tied
 * up together"). A flat list of elements forming one tree per PON port: each element is fed by a port or by one output
 * of another element, sits in a telecom room or on a tower floor, and has numbered outputs. Each output is a
 * connection point Instalaciones measures (lib/optical/tree.ts computes the light expected there).
 *
 * Designed ahead in Despliegues ("diseño") or added by an installer on site ("campo", shown "por revisar" until an
 * admin accepts it). An element with readings is retired, not removed, so its readings keep their point.
 * Stored inside the deployment (Site.optical, synced kind "sites"); `decodeNode` reads field by field and never throws.
 */
import { newId } from "../survey/id"
import { SPLIT_RATIOS, TAP_RATIOS, type TapRatio } from "../survey/design"

export const NODE_KINDS = ["plc", "fbt", "caja", "cierre", "panel", "roseta"] as const
export type NodeKind = (typeof NODE_KINDS)[number]
export const NODE_ORIGINS = ["diseño", "campo"] as const
export type NodeOrigin = (typeof NODE_ORIGINS)[number]

/** Where it sits: a telecom room, or a tower floor (1 = planta baja, 0 and below = basements). */
export type NodePlace = { roomId: string; towerId: string; floor: number | null }
/** What feeds it: a PON port of the deployment, or output `output` (1-based) of another element. */
export type NodeParent = { portId: string; nodeId: string; output: number }

export type OpticalNode = {
  id: string
  kind: NodeKind
  /** PLC splitter or a box's splitter: 1:N (0 = a box without splitter). */
  ratio: number
  /** FBT: the small (tap) side %; output 1 = tap, output 2 = through. */
  tap: TapRatio | null
  label: string
  place: NodePlace
  parent: NodeParent
  /** Fiber from what feeds it, m (null = not measured: no fiber loss counted). */
  meters: number | null
  /** The apartment each output serves ("302", "PB"), by output number. */
  apartments: Record<number, string>
  /** The model, from Materiales ("" = not said). */
  materialId: string
  origin: NodeOrigin
  addedBy: string
  addedAt: string
  /** A field element accepted by an admin (design elements are always reviewed). */
  reviewed: boolean
  /** Taken out of service; kept for its readings. */
  retired: boolean
  notes: string
}

/** Outputs of an element: a splitter's ratio, a tap's two sides, one for the rest (a box without splitter passes through). */
export function outputsOf(n: Pick<OpticalNode, "kind" | "ratio">): number {
  if (n.kind === "fbt") return 2
  if (n.kind === "plc" || n.kind === "caja") return n.ratio > 1 ? n.ratio : 1
  return 1
}

export const newNode = (p: Partial<OpticalNode> = {}): OpticalNode => ({
  id: newId(),
  kind: "plc",
  ratio: 8,
  tap: null,
  label: "",
  place: { roomId: "", towerId: "", floor: null },
  parent: { portId: "", nodeId: "", output: 1 },
  meters: null,
  apartments: {},
  materialId: "",
  origin: "diseño",
  addedBy: "",
  addedAt: "",
  reviewed: true,
  retired: false,
  notes: "",
  ...p,
})

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v)
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "")
const ID = /^[\w-]{6,64}$/
const ref = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : "")
const int = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null)

/** null when it has no valid id (it can't be pointed at). */
export function decodeNode(v: unknown): OpticalNode | null {
  if (!isObj(v) || typeof v.id !== "string" || !ID.test(v.id)) return null
  const kind = (NODE_KINDS as readonly unknown[]).includes(v.kind) ? (v.kind as NodeKind) : "plc"
  const ratio = (SPLIT_RATIOS as readonly unknown[]).includes(v.ratio) ? (v.ratio as number) : kind === "plc" ? 8 : 0
  const place = isObj(v.place) ? v.place : {}
  const parent = isObj(v.parent) ? v.parent : {}
  const apartments: Record<number, string> = {}
  if (isObj(v.apartments))
    for (const [k, a] of Object.entries(v.apartments)) {
      const o = Number(k)
      const name = str(a, 20).trim()
      if (Number.isInteger(o) && o >= 1 && o <= 64 && name) apartments[o] = name
    }
  const origin = v.origin === "campo" ? "campo" : "diseño"
  return {
    id: v.id,
    kind,
    ratio,
    tap: (TAP_RATIOS as readonly unknown[]).includes(v.tap) ? (v.tap as TapRatio) : kind === "fbt" ? 10 : null,
    label: str(v.label, 80),
    place: { roomId: ref(place.roomId), towerId: ref(place.towerId), floor: int(place.floor, -20, 200) },
    parent: { portId: ref(parent.portId), nodeId: ref(parent.nodeId), output: int(parent.output, 1, 64) ?? 1 },
    meters: typeof v.meters === "number" && Number.isFinite(v.meters) && v.meters >= 0 && v.meters <= 50000 ? v.meters : null,
    apartments,
    materialId: ref(v.materialId),
    origin,
    addedBy: str(v.addedBy, 120),
    addedAt: typeof v.addedAt === "string" && /^\d{4}-\d{2}-\d{2}/.test(v.addedAt) ? v.addedAt.slice(0, 30) : "",
    reviewed: origin === "diseño" ? true : v.reviewed === true,
    retired: v.retired === true,
    notes: str(v.notes, 2000),
  }
}

export function decodeNodes(v: unknown): OpticalNode[] {
  if (!Array.isArray(v)) return []
  const seen = new Set<string>()
  const out: OpticalNode[] = []
  for (const x of v.slice(0, 2000)) {
    const n = decodeNode(x)
    if (n && !seen.has(n.id)) {
      seen.add(n.id)
      out.push(n)
    }
  }
  return out
}

/** "Splitter 1:8", "FBT 10/90", "Caja (1:8)"… for lists; the label first when there is one. */
export function nodeTitle(n: OpticalNode, names: Record<NodeKind, string>): string {
  const spec = n.kind === "fbt" ? `${n.tap ?? 10}/${100 - (n.tap ?? 10)}` : (n.kind === "plc" || n.kind === "caja") && n.ratio > 1 ? `1:${n.ratio}` : ""
  const base = [names[n.kind], spec].filter(Boolean).join(" ")
  return n.label.trim() ? `${n.label.trim()} · ${base}` : base
}
