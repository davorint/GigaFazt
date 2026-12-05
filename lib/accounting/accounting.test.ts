import { strFromU8, unzipSync } from "fflate"
import { describe, expect, it } from "vitest"
import { newPayable } from "../finance/payables"
import { newReceivable } from "../finance/receivables"
import { newFinPayment } from "../finance/common"
import { expenseSheet, invoiceSheet, type IssuedCfdi } from "./model"
import { colName, sheetName, xlsx } from "./xlsx"

const cfdi = (p: Partial<IssuedCfdi>): IssuedCfdi => ({ uuid: "U1", serie: "A", folio: "1", total: 496, receiverRfc: "XAXX010101000", status: "active", createdAt: "2026-11-10T18:00:00Z", cancelledAt: "", clientName: "Ana", ...p })
const names = { client: (id: string) => (id === "c1" ? "Empresa Uno" : ""), rfc: (id: string) => (id === "c1" ? "EUN010101AB1" : "") }

describe("contabilidad: facturas emitidas", () => {
  it("issued in the month (Mexico City), cancelled in the month, and receivables with a UUID", () => {
    const s = invoiceSheet(
      "2026-11",
      [
        cfdi({}),
        // 2026-12-01 03:00 UTC is still Nov 30 in Mexico City.
        cfdi({ uuid: "U2", createdAt: "2026-12-01T03:00:00Z" }),
        cfdi({ uuid: "U3", createdAt: "2026-10-20T18:00:00Z", status: "cancelled", cancelledAt: "2026-11-05T18:00:00Z" }),
        cfdi({ uuid: "U4", createdAt: "2026-12-02T18:00:00Z" }),
      ],
      [newReceivable({ clientId: "c1", concept: "Red de fibra", amount: 11600, issueDate: "2026-11-15", cfdi: { uuid: "R1", method: "PPD" } }), newReceivable({ payer: "Sin UUID", amount: 50, issueDate: "2026-11-15" })],
      names
    )
    expect(s.rows.slice(1).map((r) => r[4])).toEqual(["U3", "U1", "R1", "U2", ""])
    expect(s.rows[1].slice(10)).toEqual(["Cancelada", "2026-11-05"])
    expect(s.rows[3].slice(5, 9)).toEqual(["EUN010101AB1", "Empresa Uno", "Red de fibra", "PPD"])
    // Cancelled ones don't add up.
    expect(s.rows.at(-1)?.[9]).toBe(496 + 11600 + 496)
  })
})

describe("contabilidad: gastos pagados", () => {
  it("each payment in the month, its invoice, PPD complemento and missing UUIDs", () => {
    const labels = { provider: (id: string) => (id === "p1" ? { name: "Carrier Uno", rfc: "CUN010101AB1" } : null), site: () => "Torre A", category: (c: string) => c.toUpperCase(), method: (m: string) => m }
    const b1 = newPayable({ providerId: "p1", category: "enlace", concept: "Enlace nov", siteId: "s1", amount: 3480, cfdi: { uuid: "G1", method: "PPD" }, payments: [newFinPayment({ date: "2026-11-03", amount: 1740, repDone: true, rep: "REP-9" }), newFinPayment({ date: "2026-11-20", amount: 1740 }), newFinPayment({ date: "2026-12-01", amount: 10 })] })
    const b2 = newPayable({ payee: "Ferretería", category: "materiales", concept: "Tornillos", amount: 116, payments: [newFinPayment({ date: "2026-11-10", amount: 116, method: "efectivo" })] })
    const { sheet, missingUuid, total } = expenseSheet("2026-11", [b1, b2], labels)
    expect(sheet.rows.length).toBe(5)
    expect(sheet.rows[1].slice(0, 3)).toEqual(["2026-11-03", "Carrier Uno", "CUN010101AB1"])
    expect(sheet.rows[1][12]).toBe("REP-9")
    expect(sheet.rows[2][1]).toBe("Ferretería")
    expect(sheet.rows[2][13]).toBe("Sin factura (UUID)")
    expect(sheet.rows[3][12]).toBe("Falta")
    expect(missingUuid).toBe(1)
    expect(total).toBe(1740 + 1740 + 116)
  })
})

describe("contabilidad: the .xlsx", () => {
  it("is a zip with the workbook, styles and each sheet; text escaped", () => {
    expect(colName(0)).toBe("A")
    expect(colName(27)).toBe("AB")
    expect(sheetName("Gastos/pagados: [nov]")).toBe("Gastos pagados   nov ")
    const files = unzipSync(xlsx([{ name: "Hoja", rows: [["A & B", 1.5], ["<x>", null]], money: [1] }]))
    expect(Object.keys(files).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"])
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"])
    expect(sheet).toContain("A &amp; B")
    expect(sheet).toContain("&lt;x&gt;")
    expect(sheet).toContain('<c r="B1" s="1"><v>1.5</v></c>')
  })
})
