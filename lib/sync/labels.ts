/** A short name for any synced record, for the history and "Borrados recientemente" lists. */
import { decodeContract } from "../contracts/model"
import { clientLabel, decodeClient } from "../clients/model"
import { decodeItem } from "../materials/catalog"
import { decodeNote } from "../notes/model"
import { decodePayment } from "../payments/model"
import { decodeRoll } from "../rolls/model"
import { buyLabel, decodeToolBuy } from "../toolbuys/model"
import { decodeProject, projectLabel } from "../projects/model"
import { decodeInstallation, installLabel } from "../installs/model"
import { decodeAppointment } from "../agenda/model"
import { decodePayable } from "../finance/payables"
import { decodeReceivable } from "../finance/receivables"
import { decodeProvider, providerName } from "../providers/model"
import { decodeReport, reportCode } from "../reports/model"
import { decodeSite, siteLabel } from "../sites/model"
import { decodeMove, decodeUnit } from "../stock/model"
import { decodeSurvey } from "../survey/model"
import { decodeTool, toolLabel } from "../tools/model"
import type { SyncKind } from "./protocol"
import { decodeAdjustment } from "../adjustments/model"
import { decodeOpportunity, decodeProspect } from "../pipeline/model"
import { decodeOrder, orderLabel, orderTotal } from "../orders/model"
import { decodeManagedSite, managedLabel } from "../managed/model"

export function recordLabel(kind: SyncKind, data: unknown): string {
  switch (kind) {
    case "clients": {
      const c = decodeClient(data)
      return c ? clientLabel(c) : "—"
    }
    case "sites": {
      const s = decodeSite(data)
      return s ? siteLabel(s) : "—"
    }
    case "tools": {
      const x = decodeTool(data)
      return x ? toolLabel(x) : "—"
    }
    case "providers": {
      const p = decodeProvider(data)
      return (p && providerName(p)) || "—"
    }
    case "materials":
      return decodeItem(data)?.name || "—"
    case "surveys":
      return decodeSurvey(data)?.ident.name || "—"
    case "reports": {
      const r = decodeReport(data)
      return r ? [reportCode(r), r.name].filter(Boolean).join(" · ") : "—"
    }
    case "payments": {
      const p = decodePayment(data)
      return p ? `${p.date} · $${p.amount.toLocaleString("es-MX")}` : "—"
    }
    case "notes": {
      const n = decodeNote(data)
      return n ? n.title || n.body.slice(0, 60) || "—" : "—"
    }
    case "stock": {
      const m = decodeMove(data)
      return m ? `${m.date} · ${m.kind} · ${m.qty}` : "—"
    }
    case "rolls": {
      const r = decodeRoll(data)
      return r ? `${r.code || "—"} · ${r.leftM}/${r.lengthM} m` : "—"
    }
    case "toolbuys": {
      const b = decodeToolBuy(data)
      return b ? `${b.need || "—"} · ${buyLabel(b)} · ${b.status}` : "—"
    }
    case "porpagar": {
      const p = decodePayable(data)
      return p ? `${p.dueDate || "—"} · ${p.payee || "—"} · $${p.amount}` : "—"
    }
    case "porcobrar": {
      const r = decodeReceivable(data)
      return r ? `${r.dueDate || "—"} · ${r.payer || "—"} · $${r.amount}` : "—"
    }
    case "proyectos": {
      const p = decodeProject(data)
      return p ? `${projectLabel(p)} · ${p.kind === "kit" ? "kit" : p.status} · ${p.lines.length} líneas` : "—"
    }
    case "ajustes": {
      const a = decodeAdjustment(data)
      return a ? `${a.from}${a.to ? ` → ${a.to}` : ""} · ${a.kind} · $${a.amount}${a.reason ? ` · ${a.reason}` : ""}` : "—"
    }
    case "prospectos": {
      const p = decodeProspect(data)
      return p ? `${p.name || "—"}${p.address ? ` · ${p.address}` : ""}${p.lost ? " · perdido" : ""}` : "—"
    }
    case "oportunidades": {
      const o = decodeOpportunity(data)
      return o ? `${o.company || "—"} · ${o.stage}${o.monthly ? ` · $${o.monthly}/mes` : ""}${o.oneTime ? ` · $${o.oneTime}` : ""}` : "—"
    }
    case "ordenes": {
      const o = decodeOrder(data)
      return o ? `${orderLabel(o)} · ${o.stage} · ${o.lines.length} líneas · $${orderTotal(o)}` : "—"
    }
    case "administradas": {
      const s = decodeManagedSite(data)
      return s ? `${managedLabel(s)} · ${s.devices.length} equipos` : "—"
    }
    case "instalaciones": {
      const j = decodeInstallation(data)
      return j ? `${installLabel(j)} · ${j.status}` : "—"
    }
    case "contratos": {
      const c = decodeContract(data)
      return c ? `${c.title || "—"} · ${c.kind}${c.endDate ? ` · ${c.endDate}` : ""}` : "—"
    }
    case "agenda": {
      const a = decodeAppointment(data)
      return a ? `${a.date} ${a.time} · ${a.kind} · ${a.name || "—"}` : "—"
    }
    case "units":
      return decodeUnit(data)?.serial || "—"
  }
}
