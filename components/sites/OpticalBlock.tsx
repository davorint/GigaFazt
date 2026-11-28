"use client"

import { useEffect, useState } from "react"
import { InlineField } from "@/components/interno/InlineField"
import { fetchMe } from "@/lib/team/me-client"
import { NODE_KINDS, newNode, nodeTitle, outputsOf, type NodeKind, type OpticalNode } from "@/lib/optical/model"
import { expectedAt, orphans, treeOrder } from "@/lib/optical/tree"
import { roomLabel, towerLabel, type Site } from "@/lib/sites/model"
import { CLASS_TX, GPON_CLASSES, SPLIT_RATIOS, TAP_RATIOS } from "@/lib/survey/design"
import { ConfirmRemove } from "./ConfirmRemove"
import { SheetBlock } from "./SheetBlock"
import { ADD, FIELDS, FIELDS_WIDE, ITEM, NOTE, SMALL, type T, type Up } from "./sheet-ui"

const dbm = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)} dBm`)

/** Readings per element of this deployment (Instalaciones), to refuse removing a measured one; null = not known (offline). */
function useReadingCounts(siteId: string): Record<string, number> | null {
  const [counts, setCounts] = useState<Record<string, number> | null>(null)
  useEffect(() => {
    let live = true
    fetch(`/api/interno/instalaciones/lecturas?sitio=${encodeURIComponent(siteId)}&resumen=1`, { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { counts?: Record<string, number> }).counts ?? {} : null))
      .catch(() => null)
      .then((c) => live && setCounts(c))
    return () => {
      live = false
    }
  }, [siteId])
  return counts
}

function useIsAdmin(): boolean {
  const [admin, setAdmin] = useState(false)
  useEffect(() => {
    let live = true
    void fetchMe().then((m) => live && setAdmin(!!m.access?.admin || !!m.member?.admin))
    return () => {
      live = false
    }
  }, [])
  return admin
}

/** The element and every element below it. */
function subtree(s: Site, id: string): string[] {
  const out = [id]
  for (let i = 0; i < out.length && out.length < 2000; i++) for (const n of s.optical) if (n.parent.nodeId === out[i] && !out.includes(n.id)) out.push(n.id)
  return out
}

/**
 * The deployment's optical network (owner, 2026-11-28: "the configuration of each installation is entered in
 * Despliegues so all the sections tie together"): per telecom room and PON port, the tree of splitters, taps, boxes,
 * closures, panels and outlets, with the light expected at every output and the apartment each drop serves.
 * Instalaciones measures these outputs. Elements installers add on site come in "por revisar" until an admin accepts.
 */
export function OpticalBlock({ t, s, up }: { t: T; s: Site; up: Up }) {
  const counts = useReadingCounts(s.id)
  const admin = useIsAdmin()
  const kinds = Object.fromEntries(NODE_KINDS.map((k) => [k, t(`red.kinds.${k}`)])) as Record<NodeKind, string>
  // An element with fewer outputs (kind or splitter changed) drops the apartments of the outputs it no longer has.
  const setNode = (n: OpticalNode) => {
    const outs = outputsOf(n)
    const apartments = Object.fromEntries(Object.entries(n.apartments).filter(([o]) => Number(o) <= outs))
    up({ optical: s.optical.map((x) => (x.id === n.id ? { ...n, apartments } : x)) })
  }
  const add = (n: OpticalNode) => up({ optical: [...s.optical, n] })
  const places = [
    { value: "", label: t("red.noPlace") },
    ...s.rooms.map((r, k) => ({ value: `r:${r.id}`, label: roomLabel(r, k) })),
    ...s.towers.map((x, k) => ({ value: `t:${x.id}`, label: towerLabel(x, k) })),
  ]
  const placeValue = (n: OpticalNode) => (n.place.roomId ? `r:${n.place.roomId}` : n.place.towerId ? `t:${n.place.towerId}` : "")
  const pending = s.optical.filter((n) => n.origin === "campo" && !n.reviewed).length
  const lost = orphans(s)
  const o = s.optics

  const row = (n: OpticalNode, depth: number) => {
    const measured = counts ? (subtree(s, n.id).reduce((a, id) => a + (counts[id] ?? 0), 0)) : 0
    const below = subtree(s, n.id).length - 1
    const parent = s.optical.find((x) => x.id === n.parent.nodeId)
    const outs = Array.from({ length: outputsOf(n) }, (_, k) => k + 1)
    return (
      <div key={n.id} style={{ marginLeft: `${Math.min(depth, 6) * 0.75}rem` }} className={`${ITEM} ${n.retired ? "opacity-60" : ""}`} role="group" aria-label={nodeTitle(n, kinds)}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-2">
          <p className="text-sm text-zinc-100">
            {nodeTitle(n, kinds)}
            {n.parent.nodeId && <span className="ml-2 font-mono text-xs text-zinc-400">{t("red.fromOutput", { n: n.parent.output })}</span>}
          </p>
          <div className="flex flex-wrap gap-1.5 font-mono text-[0.7rem]">
            {n.retired && <span className="rounded-full border border-white/15 px-2 py-0.5 text-zinc-300">{t("red.retired")}</span>}
            {n.origin === "campo" && (
              <span className={`rounded-full border px-2 py-0.5 ${n.reviewed ? "border-white/15 text-zinc-300" : "border-amber-300/40 text-amber-200"}`}>
                {n.reviewed ? t("red.field") : t("red.fieldPending", { who: n.addedBy || "—" })}
              </span>
            )}
          </div>
        </div>
        <details className="px-2">
          <summary className="cursor-pointer py-1 text-xs text-zinc-300 hover:text-foreground">{t("red.edit")}</summary>
          <div className={FIELDS_WIDE}>
            <InlineField kind="pick" label={t("red.kind")} value={n.kind} options={NODE_KINDS.map((k) => ({ value: k, label: kinds[k] }))} onSave={(v) => setNode({ ...n, kind: v as NodeKind, ratio: v === "plc" ? n.ratio || 8 : v === "caja" ? n.ratio : 0, tap: v === "fbt" ? (n.tap ?? 10) : null })} />
            {(n.kind === "plc" || n.kind === "caja") && (
              <InlineField kind="pick" label={t("red.ratio")} value={String(n.ratio)} options={[...(n.kind === "caja" ? [{ value: "0", label: t("red.noSplitter") }] : []), ...SPLIT_RATIOS.map((r) => ({ value: String(r), label: `1:${r}` }))]} onSave={(v) => setNode({ ...n, ratio: Number(v) })} />
            )}
            {n.kind === "fbt" && <InlineField kind="pick" label={t("red.tap")} value={String(n.tap ?? 10)} options={TAP_RATIOS.map((p) => ({ value: String(p), label: `${p}/${100 - p}` }))} onSave={(v) => setNode({ ...n, tap: Number(v) as OpticalNode["tap"] })} />}
            <InlineField kind="text" label={t("red.label")} value={n.label} onSave={(label) => setNode({ ...n, label })} hint={t("red.labelHint")} max={80} />
            <InlineField kind="pick" label={t("red.place")} value={placeValue(n)} options={places} onSave={(v) => setNode({ ...n, place: { roomId: v.startsWith("r:") ? v.slice(2) : "", towerId: v.startsWith("t:") ? v.slice(2) : "", floor: v.startsWith("t:") ? n.place.floor : null } })} />
            {n.place.towerId && <InlineField kind="number" label={t("red.floor")} integer min={-20} max={200} value={n.place.floor} onSave={(floor) => setNode({ ...n, place: { ...n.place, floor } })} hint={t("red.floorHint")} />}
            {parent && <InlineField kind="pick" label={t("red.parentOutput")} value={String(n.parent.output)} options={Array.from({ length: outputsOf(parent) }, (_, k) => ({ value: String(k + 1), label: t("red.output", { n: k + 1 }) }))} onSave={(v) => setNode({ ...n, parent: { ...n.parent, output: Number(v) } })} />}
            <InlineField kind="number" label={t("red.meters")} unit="m" max={50000} value={n.meters} onSave={(meters) => setNode({ ...n, meters })} hint={t("red.metersHint")} />
            <InlineField kind="area" label={t("red.notes")} value={n.notes} onSave={(notes) => setNode({ ...n, notes })} max={2000} className="col-span-full" />
          </div>
        </details>
        <ul className="grid grid-cols-2 gap-1 px-2 lg:grid-cols-4">
          {outs.map((out) => (
            <li key={out} className="grid gap-0.5 rounded-md border border-white/10 px-2 py-1">
              <span className="flex items-baseline justify-between gap-2 font-mono text-[0.7rem] text-zinc-400">
                <span>{n.kind === "fbt" ? t(out === 1 ? "red.tapSide" : "red.throughSide") : t("red.output", { n: out })}</span>
                <span title={t("red.expectedHint")}>{dbm(expectedAt(s, n.id, out))}</span>
              </span>
              <InlineField kind="text" label={t("red.apartment")} value={n.apartments[out] ?? ""} max={20} onSave={(v) => setNode({ ...n, apartments: Object.fromEntries(Object.entries({ ...n.apartments, [out]: v.trim() }).filter(([, a]) => a)) })} />
              {!n.retired && (
                <button type="button" className="w-fit px-2 pb-1 text-left text-xs text-zinc-300 underline decoration-white/20 underline-offset-4 hover:text-foreground" onClick={() => add(newNode({ kind: "caja", ratio: 8, place: { ...n.place }, parent: { portId: "", nodeId: n.id, output: out } }))}>
                  + {t("red.addHere")}
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2 px-2 pb-1">
          {n.origin === "campo" && !n.reviewed && admin && (
            <button type="button" className={SMALL} onClick={() => setNode({ ...n, reviewed: true })}>
              {t("red.accept")}
            </button>
          )}
          {measured > 0 || n.retired ? (
            <button type="button" className={SMALL} onClick={() => setNode({ ...n, retired: !n.retired })}>
              {n.retired ? t("red.restore") : t("red.retire")}
            </button>
          ) : (
            <ConfirmRemove label={t("red.remove")} question={t("red.confirmRemove", { name: nodeTitle(n, kinds), below })} detail={counts ? undefined : t("red.removeUnknown")} onRemove={() => {
              const gone = new Set(subtree(s, n.id))
              up({ optical: s.optical.filter((x) => !gone.has(x.id)) })
            }} />
          )}
          {measured > 0 && <span className={NOTE}>{t("red.measured", { n: measured })}</span>}
        </div>
      </div>
    )
  }

  return (
    <SheetBlock id="red" title={t("nav.red")} aside={t("red.aside", { n: s.optical.filter((n) => !n.retired).length, pending })}>
      <p className="px-2 text-sm text-zinc-300">{t("red.intro")}</p>
      <div className={ITEM}>
        <p className="px-2 text-xs font-medium text-zinc-100">{t("red.optics")}</p>
        <div className={FIELDS}>
          <InlineField kind="pick" label={t("red.cls")} value={o.cls} options={GPON_CLASSES.map((c) => ({ value: c, label: c }))} onSave={(cls) => up({ optics: { ...o, cls, txDbm: CLASS_TX[cls] ?? o.txDbm } })} />
          <InlineField kind="number" label={t("red.tx")} unit="dBm" min={-10} max={20} value={o.txDbm} onSave={(v) => up({ optics: { ...o, txDbm: v ?? CLASS_TX[o.cls] ?? 3 } })} hint={t("red.txHint")} />
          <InlineField kind="pick" label={t("red.joint")} value={o.joint} options={[{ value: "splice", label: t("red.splice") }, { value: "connector", label: t("red.connector") }]} onSave={(v) => up({ optics: { ...o, joint: v === "connector" ? "connector" : "splice" } })} />
          <InlineField kind="number" label={t("red.fixed")} integer max={20} value={o.fixedConnectors} onSave={(v) => up({ optics: { ...o, fixedConnectors: v ?? 3 } })} hint={t("red.fixedHint")} />
        </div>
        <p className={NOTE}>{t("red.sources")}</p>
      </div>
      {s.rooms.map((r, i) =>
        r.ports.map((p, k) => {
          const tree = treeOrder(s, p.id)
          const tower = s.towers.findIndex((x) => x.id === p.towerId)
          return (
            <div key={p.id} role="group" aria-labelledby={`red-${p.id}`} className="grid gap-2 rounded-lg border border-white/15 p-2 sm:p-3">
              <h3 id={`red-${p.id}`} className="px-2 text-sm font-medium text-foreground">
                {t("red.port", { port: p.port || String(k + 1), room: roomLabel(r, i), tower: tower >= 0 ? towerLabel(s.towers[tower], tower) : "—" })}
              </h3>
              {p.splitters.trim() && <p className={NOTE}>{t("red.oldNotes", { text: p.splitters })}</p>}
              {!tree.length && <p className={NOTE}>{t("red.empty")}</p>}
              {tree.map(({ node, depth }) => row(node, depth))}
              <button type="button" className={ADD} onClick={() => add(newNode({ kind: "plc", ratio: 8, place: { roomId: r.id, towerId: "", floor: null }, parent: { portId: p.id, nodeId: "", output: 1 } }))}>
                + {t("red.addRoot")}
              </button>
            </div>
          )
        })
      )}
      {!s.rooms.some((r) => r.ports.length) && <p className={NOTE}>{t("red.noPorts")}</p>}
      {lost.length > 0 && (
        <div className="grid gap-2 rounded-lg border border-amber-300/30 p-2 sm:p-3">
          <p className="px-2 text-sm text-amber-100">{t("red.orphans", { n: lost.length })}</p>
          {lost.map((n) => (
            <div key={n.id} className={ITEM}>
              <p className="px-2 text-sm text-zinc-100">{nodeTitle(n, kinds)}</p>
              <InlineField kind="pick" label={t("red.attach")} value="" options={[{ value: "", label: "—" }, ...s.rooms.flatMap((r) => r.ports.map((p) => ({ value: p.id, label: t("red.portShort", { port: p.port || "—" }) })))]} onSave={(portId) => portId && setNode({ ...n, parent: { portId, nodeId: "", output: 1 } })} />
            </div>
          ))}
        </div>
      )}
    </SheetBlock>
  )
}
