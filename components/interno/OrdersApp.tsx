"use client"

import { useId, useState, useSyncExternalStore } from "react"
import { useTranslations } from "next-intl"
import { NumberField } from "@/components/mikrotik/NumberField"
import { TextField } from "@/components/mikrotik/TextField"
import { localToday } from "@/lib/clients/from-lead"
import { payablesStore } from "@/lib/finance/store"
import { effectiveOffer, mxn, type Item } from "@/lib/materials/catalog"
import { catalogServerSnapshot, catalogSnapshot, subscribeCatalog } from "@/lib/materials/store"
import { isPaid, lineTotal, newLine, newOrder, orderLabel, orderTotal, receiveOrder, type OrderLine, type PurchaseOrder } from "@/lib/orders/model"
import { ordersStore } from "@/lib/orders/store"
import { providersServerSnapshot, providersSnapshot, subscribeProviders } from "@/lib/providers/store"
import { siteLabel } from "@/lib/sites/model"
import { sitesServerSnapshot, sitesSnapshot, subscribeSites } from "@/lib/sites/store"
import { BODEGA, placeSite, sitePlace } from "@/lib/stock/model"
import { movesStore, unitsStore } from "@/lib/stock/store"
import { readState } from "@/lib/sync/state"
import { bestOffer, buyLabel, isOpen as buyOpen, type ToolBuy } from "@/lib/toolbuys/model"
import { toolBuysStore } from "@/lib/toolbuys/store"
import { saveTool, subscribeTools, toolsServerSnapshot, toolsSnapshot } from "@/lib/tools/store"

const BTN = "inline-flex min-h-10 w-fit items-center rounded-full border border-white/15 px-3.5 text-sm text-zinc-100 hover:bg-white/5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const PRIMARY = "h-11 w-fit rounded-full bg-white px-5 text-sm font-medium text-zinc-950 hover:bg-zinc-200 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const DANGER = "inline-flex min-h-10 w-fit items-center rounded-full border border-red-400/30 px-3.5 text-sm text-red-200 hover:bg-red-400/10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
const INPUT = "h-11 w-full rounded-md border border-input bg-white/[0.03] px-2.5 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm [color-scheme:dark]"
const LABEL = "font-mono text-xs text-zinc-300"
type Filter = "abiertas" | "recibidas" | "canceladas" | "todas"

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const id = useId()
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={INPUT}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

function useRefs() {
  const items = useSyncExternalStore(subscribeCatalog, catalogSnapshot, catalogServerSnapshot)
  const buys = useSyncExternalStore(toolBuysStore.subscribe, toolBuysStore.snapshot, toolBuysStore.serverSnapshot)
  const providers = useSyncExternalStore(subscribeProviders, providersSnapshot, providersServerSnapshot)
  const sites = useSyncExternalStore(subscribeSites, sitesSnapshot, sitesServerSnapshot)
  const payables = useSyncExternalStore(payablesStore.subscribe, payablesStore.snapshot, payablesStore.serverSnapshot)
  return { loaded: items.loaded && buys.loaded && providers.loaded && sites.loaded && payables.loaded, items: items.items, buys: buys.list, providers: providers.list, sites: sites.list, payables: payables.list }
}

/** /interno/admin/ordenes (owner, 2026-12-05): purchase orders for materials and tools; receiving records stock, tools and the bill. */
export function OrdersApp() {
  const t = useTranslations("ordenes")
  const store = useSyncExternalStore(ordersStore.subscribe, ordersStore.snapshot, ordersStore.serverSnapshot)
  const refs = useRefs()
  const [filter, setFilter] = useState<Filter>("abiertas")
  const [adding, setAdding] = useState(false)
  const [msg, setMsg] = useState("")
  if (!store.loaded || !refs.loaded) return <p className="mt-6 text-sm text-zinc-400">{t("loading")}</p>
  const shown = store.list
    .filter((o) => (filter === "abiertas" ? o.stage === "solicitada" || o.stage === "pedida" : filter === "recibidas" ? o.stage === "recibida" : filter === "canceladas" ? o.stage === "cancelada" : true))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return (
    <div className="mt-6 grid gap-5">
      <div className="max-w-xs">
        <Select label={t("filter")} value={filter} onChange={(v) => (setFilter(v as Filter), setMsg(""))} options={(["abiertas", "recibidas", "canceladas", "todas"] as Filter[]).map((f) => ({ value: f, label: t(`filters.${f}`) }))} />
      </div>
      {msg && (
        <p role="status" className="text-sm text-emerald-300">
          {msg}
        </p>
      )}
      {adding ? (
        <OrderForm initial={null} onDone={() => setAdding(false)} />
      ) : (
        <button type="button" className={BTN} onClick={() => setAdding(true)}>
          {t("add")}
        </button>
      )}
      {shown.length ? (
        <ul className="grid gap-3">
          {shown.map((o) => (
            <li key={o.id}>
              <OrderCard
                o={o}
                paid={isPaid(o, refs.payables)}
                onReceived={(label) => {
                  // The order leaves "Por recibir": show where it went and what was recorded.
                  setFilter("recibidas")
                  setMsg(t("receivedMsg", { label }))
                }}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-400">{t("none")}</p>
      )}
    </div>
  )
}

function OrderCard({ o, paid, onReceived }: { o: PurchaseOrder; paid: boolean; onReceived: (label: string) => void }) {
  const t = useTranslations("ordenes")
  const refs = useRefs()
  const [mode, setMode] = useState<"" | "edit" | "receive">("")
  const provider = refs.providers.find((p) => p.id === o.supplierId)
  const placeName = (p: string) => {
    const s = p === BODEGA ? undefined : refs.sites.find((x) => x.id === placeSite(p))
    return p === BODEGA ? t("bodega") : s ? siteLabel(s) : "—"
  }
  const stage = paid ? "pagada" : o.stage
  const tone = stage === "pagada" ? "text-emerald-300" : stage === "recibida" ? "text-sky-200" : stage === "cancelada" ? "text-zinc-400" : "text-amber-200"
  return (
    <article aria-labelledby={`oc-${o.id}`} className="grid gap-2 rounded-xl border border-white/10 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`oc-${o.id}`} className="text-base text-zinc-100">
          {orderLabel(o)} · {provider ? provider.tradeName || provider.legalName : o.supplier || "—"}
        </h2>
        <span className={`font-mono text-xs uppercase ${tone}`}>{t(`stages.${stage}`)}</span>
      </div>
      <ul className="grid gap-0.5 text-sm text-zinc-300">
        {o.lines.map((l) => (
          <li key={l.id}>{t("lineShown", { qty: l.qty, name: l.description || "—", price: lineTotal(l) === null ? t("noPrice") : mxn(lineTotal(l) ?? 0) })}</li>
        ))}
      </ul>
      <p className="font-mono text-sm text-zinc-100">{t("total", { total: mxn(orderTotal(o)) })}</p>
      <p className="text-xs text-zinc-400">{[o.orderedAt ? t("orderedAt", { date: o.orderedAt }) : "", o.receivedAt ? t("receivedAt", { date: o.receivedAt }) : "", o.lines.some((l) => l.kind === "material") ? `${t("place")}: ${placeName(o.place)}` : "", o.by].filter(Boolean).join(" · ")}</p>
      {o.notes && <p className="text-sm whitespace-pre-line text-zinc-400">{o.notes}</p>}
      {mode === "edit" ? (
        <OrderForm initial={o} onDone={() => setMode("")} />
      ) : mode === "receive" ? (
        <ReceiveForm o={o} placeName={placeName} onDone={(received) => (setMode(""), received && onReceived(orderLabel(o)))} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {(o.stage === "solicitada" || o.stage === "pedida") && (
            <>
              <button type="button" className={BTN} onClick={() => setMode("edit")}>
                {t("edit")}
              </button>
              {o.stage === "solicitada" && (
                <button type="button" className={BTN} onClick={() => ordersStore.save({ ...o, stage: "pedida", orderedAt: localToday() })}>
                  {t("markOrdered")}
                </button>
              )}
              <button type="button" className={BTN} onClick={() => setMode("receive")}>
                {t("receive")}
              </button>
              <button type="button" className={DANGER} onClick={() => window.confirm(t("confirmCancel")) && ordersStore.save({ ...o, stage: "cancelada" })}>
                {t("cancelOrder")}
              </button>
            </>
          )}
          {o.payableId && (
            <a className={BTN} href={`/interno/admin/cuentas-por-pagar?p=${o.payableId}`}>
              {t("toBill")}
            </a>
          )}
        </div>
      )}
    </article>
  )
}

function ReceiveForm({ o, placeName, onDone }: { o: PurchaseOrder; placeName: (p: string) => string; onDone: (received: boolean) => void }) {
  const t = useTranslations("ordenes")
  const id = useId()
  const refs = useRefs()
  const tools = useSyncExternalStore(subscribeTools, toolsSnapshot, toolsServerSnapshot).list
  const units = useSyncExternalStore(unitsStore.subscribe, unitsStore.snapshot, unitsStore.serverSnapshot).list
  const serialized = o.lines.filter((l) => l.kind === "material" && refs.items.find((i) => i.id === l.refId)?.serialized)
  const [serials, setSerials] = useState<Record<string, string>>(() => Object.fromEntries(serialized.map((l) => [l.id, l.serials.join("\n")])))
  const [errors, setErrors] = useState<string[]>([])
  const receive = () => {
    const withSerials = { ...o, lines: o.lines.map((l) => (serials[l.id] !== undefined ? { ...l, serials: serials[l.id].split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean) } : l)) }
    const res = receiveOrder(withSerials, { items: refs.items, units, tools, toolBuys: refs.buys, providers: refs.providers }, localToday(), readState().name)
    if (!res.ok) return setErrors([...new Set(res.errors.map((e) => e.split(":")[0]))])
    const r = res.r
    if (r.moves.length) movesStore.save(...r.moves)
    if (r.units.length) unitsStore.save(...r.units)
    for (const x of r.tools) saveTool(x)
    if (r.toolBuys.length) toolBuysStore.save(...r.toolBuys)
    payablesStore.save(r.payable)
    ordersStore.save(r.order)
    onDone(true)
  }
  return (
    <div role="group" aria-label={t("receive")} className="grid gap-3 rounded-xl border border-white/15 p-3">
      <p className="text-sm text-zinc-300">{t("receiveLead", { place: placeName(o.place), total: mxn(orderTotal(o)) })}</p>
      {serialized.map((l) => (
        <div key={l.id} className="grid gap-1.5">
          <label htmlFor={`${id}-${l.id}`} className={LABEL}>
            {t("serials", { name: l.description, qty: l.qty })}
          </label>
          <textarea id={`${id}-${l.id}`} rows={Math.min(8, Math.max(2, l.qty))} value={serials[l.id] ?? ""} onChange={(e) => setSerials((s) => ({ ...s, [l.id]: e.target.value }))} className="rounded-md border border-input bg-white/[0.03] px-2.5 py-2 font-mono text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm" />
        </div>
      ))}
      {errors.length > 0 && (
        <div role="alert" className="grid gap-1 text-sm text-red-200">
          {errors.map((e) => (
            <p key={e}>{t(`errors.${e}`)}</p>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY} onClick={receive}>
          {t("confirmReceive")}
        </button>
        <button type="button" className={BTN} onClick={() => onDone(false)}>
          {t("cancel")}
        </button>
      </div>
    </div>
  )
}

const itemPrice = (it: Item | undefined) => (it ? (effectiveOffer(it)?.price ?? it.price) : null)
const buyPrice = (b: ToolBuy | undefined) => (b ? (bestOffer(b)?.price ?? null) : null)

function OrderForm({ initial, onDone }: { initial: PurchaseOrder | null; onDone: () => void }) {
  const t = useTranslations("ordenes")
  const refs = useRefs()
  const [o, setO] = useState<PurchaseOrder>(() => initial ?? newOrder())
  const [error, setError] = useState("")
  const OTHER = "__otro"
  const [supplierPick, setSupplierPick] = useState(initial ? initial.supplierId || (initial.supplier ? OTHER : "") : "")
  const setLine = (l: OrderLine) => setO((x) => ({ ...x, lines: x.lines.map((y) => (y.id === l.id ? l : y)) }))
  const items = [...refs.items].sort((a, b) => a.name.localeCompare(b.name, "es"))
  const buys = refs.buys.filter((b) => buyOpen(b) || o.lines.some((l) => l.refId === b.id))
  const save = () => {
    if (!o.supplierId && !o.supplier.trim()) return setError(t("needSupplier"))
    if (!o.lines.length) return setError(t("noLines"))
    if (o.lines.some((l) => !l.refId)) return setError(t("needPick"))
    ordersStore.save({ ...o, supplier: o.supplierId ? "" : o.supplier.trim(), by: o.by || readState().name })
    onDone()
  }
  return (
    <div role="group" aria-label={initial ? t("edit") : t("add")} className="grid gap-3 rounded-xl border border-white/15 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t("supplier")}
          value={supplierPick}
          onChange={(v) => {
            setSupplierPick(v)
            setO((x) => ({ ...x, supplierId: v === OTHER ? "" : v }))
          }}
          options={[{ value: "", label: t("pickOne") }, ...[...refs.providers].sort((a, b) => (a.tradeName || a.legalName).localeCompare(b.tradeName || b.legalName, "es")).map((p) => ({ value: p.id, label: p.tradeName || p.legalName || "—" })), { value: OTHER, label: t("otherSupplier") }]}
        />
        {supplierPick === OTHER && <TextField label={t("supplierName")} value={o.supplier} onChange={(v) => setO((x) => ({ ...x, supplier: v.slice(0, 160) }))} />}
        {o.lines.some((l) => l.kind === "material") && (
          <Select label={t("place")} value={o.place} onChange={(v) => setO((x) => ({ ...x, place: v }))} options={[{ value: BODEGA, label: t("bodega") }, ...refs.sites.map((s) => ({ value: sitePlace(s.id), label: siteLabel(s) }))]} />
        )}
      </div>
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-medium text-zinc-100">{t("lines")}</legend>
        {o.lines.map((l, i) => (
          <div key={l.id} role="group" aria-label={`${t("lines")} ${i + 1}`} className="grid gap-2 rounded-lg border border-white/10 p-2.5 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
            {l.kind === "material" ? (
              <Select
                label={t("material")}
                value={l.refId}
                onChange={(v) => {
                  const it = items.find((x) => x.id === v)
                  setLine({ ...l, refId: v, description: it?.name ?? "", unitPrice: l.unitPrice ?? itemPrice(it) })
                }}
                options={[{ value: "", label: t("pickOne") }, ...items.map((x) => ({ value: x.id, label: `${x.name} (${x.unit})` }))]}
              />
            ) : (
              <Select
                label={t("tool")}
                value={l.refId}
                onChange={(v) => {
                  const b = buys.find((x) => x.id === v)
                  setLine({ ...l, refId: v, description: b ? `${b.need} · ${buyLabel(b)}` : "", unitPrice: l.unitPrice ?? buyPrice(b) })
                }}
                options={[{ value: "", label: t("pickOne") }, ...buys.map((b) => ({ value: b.id, label: `${b.need} · ${buyLabel(b)}` }))]}
              />
            )}
            <NumberField label={t("qty")} unit="" precision={3} min={0.001} max={1e6} value={l.qty} onChange={(v) => setLine({ ...l, qty: v ?? 1 })} />
            <NumberField label={t("unitPrice")} unit="MXN" optional precision={2} max={1e8} value={l.unitPrice} onChange={(v) => setLine({ ...l, unitPrice: v })} />
            <button type="button" className={DANGER} onClick={() => setO((x) => ({ ...x, lines: x.lines.filter((y) => y.id !== l.id) }))}>
              {t("removeLine")}
            </button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN} onClick={() => setO((x) => ({ ...x, lines: [...x.lines, newLine({ kind: "material" })] }))}>
            {t("addMaterial")}
          </button>
          <button type="button" className={BTN} onClick={() => setO((x) => ({ ...x, lines: [...x.lines, newLine({ kind: "herramienta" })] }))}>
            {t("addTool")}
          </button>
        </div>
        {o.lines.length > 0 && <p className="font-mono text-sm text-zinc-100">{t("total", { total: mxn(orderTotal(o)) })}</p>}
      </fieldset>
      <TextField label={t("notes")} value={o.notes} onChange={(v) => setO((x) => ({ ...x, notes: v.slice(0, 2000) }))} />
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY} onClick={save}>
          {t("save")}
        </button>
        <button type="button" className={BTN} onClick={onDone}>
          {t("cancel")}
        </button>
      </div>
    </div>
  )
}
