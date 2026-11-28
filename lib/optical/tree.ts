/**
 * Walking a deployment's optical tree (lib/optical/model.ts): the path from the PON port to an element, the light
 * expected at each output, and the connection points each kind of installation measures.
 *
 * Expected light at an output = the port's power − the fixed connectors (OLT patch panel, box outlet, ONT) − for every
 * element on the path its two joints (splices or connectors, as the deployment's optics say) and the loss of the
 * output taken − the fiber counted where its length is known. PLC losses from lib/olt-kb (via splitLoss), FBT from
 * the deployment's optics taps (sourced defaults in lib/survey/design). Null when the path is broken (missing parent,
 * a loop from bad data) or a ratio has no known loss.
 */
import { parseApartment } from "../sites/apartment"
import { DEFAULT_TAPS, splitLoss, type Optics } from "../survey/design"
import type { Site } from "../sites/model"
import { outputsOf, type OpticalNode } from "./model"

const MAX_DEPTH = 20
const round1 = (x: number) => Math.round(x * 10) / 10

/** A place to measure: an element's output, at the element ("salida") or at the far end of its drop ("extremo"). */
export type PointAt = "salida" | "extremo"
export type Point = { nodeId: string; output: number; at: PointAt; expected: number | null; apartment: string }
export const pointKey = (p: Pick<Point, "nodeId" | "output" | "at">) => `${p.nodeId}:${p.output}:${p.at}`

const portIds = (s: Site) => new Set(s.rooms.flatMap((r) => r.ports.map((p) => p.id)))

/** Root (fed by a port) → the element; null when a parent is missing, the root's port is gone or the data loops. */
export function pathTo(s: Site, nodeId: string): OpticalNode[] | null {
  const byId = new Map(s.optical.map((n) => [n.id, n]))
  const ports = portIds(s)
  const out: OpticalNode[] = []
  let cur = byId.get(nodeId)
  while (cur) {
    if (out.length >= MAX_DEPTH || out.includes(cur)) return null
    out.unshift(cur)
    if (cur.parent.portId) return ports.has(cur.parent.portId) ? out : null
    cur = cur.parent.nodeId ? byId.get(cur.parent.nodeId) : undefined
  }
  return null
}

/** The loss of taking output `output` of an element (dB); null for a ratio without a known loss. */
export function outputLoss(n: OpticalNode, output: number, o: Optics): number | null {
  if (n.kind === "fbt") {
    const pct = n.tap ?? 10
    const t = o.taps.find((x) => x.pct === pct) ?? DEFAULT_TAPS.find((x) => x.pct === pct)
    if (!t) return null
    return output === 1 ? t.small : t.large
  }
  if (n.kind === "plc" || n.kind === "caja") return splitLoss(n.ratio)
  return 0
}

/** The light expected at an element's output (dBm, one decimal); "extremo" adds the drop's far connector. */
export function expectedAt(s: Site, nodeId: string, output: number, at: PointAt = "salida"): number | null {
  const path = pathTo(s, nodeId)
  if (!path) return null
  const o = s.optics
  const joint = 2 * (o.joint === "connector" ? o.connectorDb : o.spliceDb)
  let loss = o.fixedConnectors * o.connectorDb
  for (let i = 0; i < path.length; i++) {
    const n = path[i]
    const taken = i === path.length - 1 ? output : path[i + 1].parent.output
    const l = outputLoss(n, taken, o)
    if (l === null) return null
    loss += l + joint + ((n.meters ?? 0) / 1000) * o.fiberDbKm
  }
  if (at === "extremo") loss += o.connectorDb
  return round1(o.txDbm - loss)
}

const childrenAt = (s: Site, nodeId: string, output: number) => s.optical.filter((n) => !n.retired && n.parent.nodeId === nodeId && n.parent.output === output)

/** Every output of the given elements (retired ones left out), in the given order. */
export function pointsOf(s: Site, nodeIds: string[]): Point[] {
  const byId = new Map(s.optical.map((n) => [n.id, n]))
  return nodeIds.flatMap((id) => {
    const n = byId.get(id)
    if (!n || n.retired) return []
    return Array.from({ length: outputsOf(n) }, (_, k) => k + 1).map((output) => ({ nodeId: id, output, at: "salida" as const, expected: expectedAt(s, id, output), apartment: n.apartments[output] ?? "" }))
  })
}

/** Elements placed in a tower (room elements feeding it are not counted). */
export const towerNodes = (s: Site, towerId: string) => s.optical.filter((n) => !n.retired && n.place.towerId === towerId).map((n) => n.id)

/** The same apartment written two ways ("302", "3-02", "3B" with the floor read the same) or the same text. */
export function sameApartment(a: string, b: string): boolean {
  const fa = a.trim().toLocaleLowerCase("es")
  const fb = b.trim().toLocaleLowerCase("es")
  if (!fa || !fb) return false
  if (fa === fb) return true
  const pa = parseApartment(a, 200)
  const pb = parseApartment(b, 200)
  return !!pa && !!pb && pa.floor !== null && pa.unit !== null && pa.floor === pb.floor && pa.unit === pb.unit
}

/**
 * A new apartment's points: the output its drop takes (at the box) and the drop's far end (at the apartment: the
 * outlet's output when an outlet hangs there, else the end of the drop itself). Empty when no output names it.
 */
export function apartmentPoints(s: Site, towerId: string, apartment: string): Point[] {
  const hit = s.optical
    .filter((n) => !n.retired && (!towerId || !n.place.towerId || n.place.towerId === towerId))
    .flatMap((n) => Object.entries(n.apartments).map(([o, a]) => ({ n, output: Number(o), a })))
    .find((x) => sameApartment(x.a, apartment))
  if (!hit) return []
  const box: Point = { nodeId: hit.n.id, output: hit.output, at: "salida", expected: expectedAt(s, hit.n.id, hit.output), apartment: hit.a }
  const outlet = childrenAt(s, hit.n.id, hit.output).find((c) => c.kind === "roseta")
  const end: Point = outlet
    ? { nodeId: outlet.id, output: 1, at: "salida", expected: expectedAt(s, outlet.id, 1), apartment: hit.a }
    : { ...box, at: "extremo", expected: expectedAt(s, hit.n.id, hit.output, "extremo") }
  return [box, end]
}

/** Outputs of an element nothing hangs from and no apartment uses (free to connect a new client). */
export function freeOutputs(s: Site, n: OpticalNode): number[] {
  return Array.from({ length: outputsOf(n) }, (_, k) => k + 1).filter((o) => !n.apartments[o] && !childrenAt(s, n.id, o).length)
}

/** Elements in tree order (each port's tree depth first), with their depth, for the indented list. */
export function treeOrder(s: Site, portId: string): { node: OpticalNode; depth: number }[] {
  const out: { node: OpticalNode; depth: number }[] = []
  const seen = new Set<string>()
  const walk = (parent: { portId?: string; nodeId?: string }, depth: number) => {
    if (depth > MAX_DEPTH) return
    const kids = s.optical
      .filter((n) => (parent.portId ? n.parent.portId === parent.portId : !n.parent.portId && n.parent.nodeId === parent.nodeId))
      .sort((a, b) => a.parent.output - b.parent.output)
    for (const k of kids) {
      if (seen.has(k.id)) continue
      seen.add(k.id)
      out.push({ node: k, depth })
      walk({ nodeId: k.id }, depth + 1)
    }
  }
  walk({ portId }, 0)
  return out
}

/** Elements no port tree reaches (their parent is gone): listed apart so they can be reattached. */
export function orphans(s: Site): OpticalNode[] {
  const reached = new Set(s.rooms.flatMap((r) => r.ports.flatMap((p) => treeOrder(s, p.id).map((x) => x.node.id))))
  return s.optical.filter((n) => !reached.has(n.id))
}
