// Contabilidad (owner 2026-12-05): the accountant's monthly .xlsx — this month's issued CFDIs and paid bills, a payment
// without a UUID counted, Cobranza refused, and the file opens in a spreadsheet library (openpyxl, when Python has it).
// Throwaway payables, receivable, CFDI and account (wdtest-cont-*), removed at the end.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const fs = require("node:fs"), path = require("node:path")
const { execFileSync } = require("node:child_process")
const SP = process.env.SP, B = "http://localhost:3000"
const root = path.join(__dirname, "..")
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const change = (data) => ({ id: data.id, baseVersion: null, data, deleted: false, editedAt: new Date().toISOString() })
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  const cobId = (await db.query(`insert into team_members (name, pass_hash, admin, role) values ('Prueba Contabilidad cobranza', 'x', false, 'cobranza') returning id`)).rows[0].id
  try {
    const slash = (p) => p.split(path.sep).join("/")
    fs.writeFileSync(
      path.join(SP, "mint-cont.test.ts"),
      ['import { it } from "vitest"', 'import { writeFileSync } from "node:fs"', 'it("mint", async () => {', `  const auth = await import(${JSON.stringify(slash(path.join(root, "lib", "internal-auth.ts")))})`, `  writeFileSync(${JSON.stringify(slash(path.join(SP, "cookie-cont-cob.txt")))}, await auth.newSession(Date.now(), ${JSON.stringify(cobId)}))`, "})", ""].join("\n")
    )
    execFileSync(process.execPath, ["--env-file=.env.local", "node_modules/vitest/vitest.mjs", "run", "--root", SP, "--dir", SP, path.join(SP, "mint-cont.test.ts")], { cwd: root, stdio: "ignore" })
    const cob = fs.readFileSync(path.join(SP, "cookie-cont-cob.txt"), "utf8")
    const H = (cookie) => ({ cookie: `gf_interno=${cookie}`, "content-type": "application/json", "x-interno-nombre": "Prueba%20WD" })
    // A month with nothing else of ours in it: far ahead, so real data doesn't change the counts.
    const month = "2031-07"
    const now = new Date().toISOString()
    const sync = (kind, data) => fetch(B + "/api/interno/sync", { method: "POST", headers: H(admin), body: JSON.stringify({ kind, since: 0, changes: [change(data)] }) })
    const pay = (id, date, amount, extra = {}) => ({ id, date, amount, method: "transferencia", reference: "R-" + id, repDone: false, rep: "", ...extra })
    await sync("porpagar", { id: "wdtest-cont-p1", payee: "Carrier Prueba & Cía", category: "enlace", concept: "Enlace julio", amount: 3480, issueDate: `${month}-01`, dueDate: `${month}-10`, payments: [pay("wdtest-cont-x1", `${month}-05`, 3480)], cfdi: { uuid: "AAAAAAAA-0000-4000-8000-000000000001", method: "PUE" }, createdAt: now, updatedAt: now })
    await sync("porpagar", { id: "wdtest-cont-p2", payee: "Ferretería Prueba", category: "materiales", concept: "Tornillos", amount: 116, issueDate: `${month}-02`, dueDate: `${month}-02`, payments: [pay("wdtest-cont-x2", `${month}-02`, 116)], cfdi: { uuid: "", method: "" }, createdAt: now, updatedAt: now })
    await sync("porcobrar", { id: "wdtest-cont-r1", payer: "Empresa Prueba", category: "proyecto", concept: "Red de fibra", amount: 11600, issueDate: `${month}-15`, dueDate: `${month}-30`, payments: [], cfdi: { uuid: "BBBBBBBB-0000-4000-8000-000000000002", method: "PPD" }, createdAt: now, updatedAt: now })
    await db.query(`insert into cfdis (id, client_id, uuid, serie, folio, total, receiver_rfc, created_at) values ('wdtest-cont-f1', 'wdtest-cont-c', 'CCCCCCCC-0000-4000-8000-000000000003', 'A', '77', 496, 'XAXX010101000', $1)`, [`${month}-10T18:00:00Z`])
    const sum = await (await fetch(`${B}/api/interno/contabilidad?mes=${month}&resumen=1`, { headers: H(admin) })).json()
    console.log("summary:", sum.invoices, sum.expenses, sum.missingUuid, sum.paid)
    console.log("cobranza:", (await fetch(`${B}/api/interno/contabilidad?mes=${month}&resumen=1`, { headers: H(cob) })).status, "bad month:", (await fetch(`${B}/api/interno/contabilidad?mes=2031-13`, { headers: H(admin) })).status)
    const r = await fetch(`${B}/api/interno/contabilidad?mes=${month}`, { headers: H(admin) })
    const file = path.join(SP, "contabilidad.xlsx")
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()))
    console.log("download:", r.status, r.headers.get("content-disposition"))
    let opened = "no-python"
    try {
      opened = execFileSync("python", ["-I", "-c", "import sys, openpyxl; sys.stdout.reconfigure(encoding='utf-8'); wb = openpyxl.load_workbook(sys.argv[1]); print('|'.join(f'{ws.title}:{ws.max_row}:{ws.cell(2, 2).value}' for ws in wb))", file]).toString().trim()
    } catch {}
    console.log("opened:", opened)
  } finally {
    for (const t of ["payable_versions", "receivable_versions"]) await db.query(`delete from ${t} where ${t.startsWith("payable") ? "payable_id" : "receivable_id"} like 'wdtest-cont-%'`).catch(() => {})
    await db.query(`delete from payables where id like 'wdtest-cont-%'`).catch(() => {})
    await db.query(`delete from receivables where id like 'wdtest-cont-%'`).catch(() => {})
    await db.query(`delete from cfdis where id like 'wdtest-cont-%'`).catch(() => {})
    console.log("cleanup accounts:", (await db.query(`delete from team_members where id = $1`, [cobId])).rowCount)
    await db.end()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
