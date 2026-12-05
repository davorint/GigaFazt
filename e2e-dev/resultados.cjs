// Números → Estado de resultados (owner 2026-12-05): a bill paid this month for a building shows in the month's
// expenses, its category and its building; the page fits a phone. Throwaway site and bill (wdtest-pnl-*), removed after.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const { chromium } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const SP = process.env.SP, B = "http://localhost:3000"
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const change = (data) => ({ id: data.id, baseVersion: null, data, deleted: false, editedAt: new Date().toISOString() })
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  try {
    const H = { cookie: `gf_interno=${admin}`, "content-type": "application/json", "x-interno-nombre": "Prueba%20WD" }
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date())
    const now = new Date().toISOString()
    const sync = (kind, data) => fetch(B + "/api/interno/sync", { method: "POST", headers: H, body: JSON.stringify({ kind, since: 0, changes: [change(data)] }) })
    await sync("sites", { id: "wdtest-pnl-site", name: "Torre Resultados Prueba", address: "Av. Prueba 50", municipality: "Cuernavaca", createdAt: now, updatedAt: now })
    await sync("porpagar", { id: "wdtest-pnl-p1", payee: "Arrendador Prueba", category: "renta", concept: "Renta prueba", siteId: "wdtest-pnl-site", amount: 1234.5, issueDate: today, dueDate: today, payments: [{ id: "wdtest-pnl-x1", date: today, amount: 1234.5, method: "transferencia", reference: "", repDone: false, rep: "" }], cfdi: { uuid: "", method: "" }, createdAt: now, updatedAt: now })
    const b = await chromium.launch()
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX" })
    await ctx.addCookies([{ name: "gf_interno", value: admin, domain: "localhost", path: "/" }])
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem("gigafazt-nombre", "Prueba WD")
      } catch {}
    })
    const p = await ctx.newPage()
    const errors = []
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 160)))
    await p.goto(B + "/interno/admin/numeros")
    const sec = p.locator("section", { has: p.getByRole("heading", { name: "Estado de resultados" }) })
    await sec.waitFor({ timeout: 30000 })
    const row = sec.locator("li", { hasText: "Torre Resultados Prueba" })
    await row.waitFor({ timeout: 30000 })
    console.log("building:", (await row.innerText()).replace(/\s+/g, " ").includes("1,234.50"), "renta listed:", (await sec.getByText("Renta", { exact: true }).count()) > 0)
    if (process.env.SHOT) await sec.screenshot({ path: process.env.SHOT })
    console.log("overflow", await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "errors", JSON.stringify(errors))
    await b.close()
  } finally {
    await db.query(`delete from payable_versions where payable_id like 'wdtest-pnl-%'`).catch(() => {})
    await db.query(`delete from payables where id like 'wdtest-pnl-%'`).catch(() => {})
    await db.query(`delete from site_versions where site_id like 'wdtest-pnl-%'`).catch(() => {})
    console.log("cleanup:", (await db.query(`delete from sites where id like 'wdtest-pnl-%'`)).rowCount)
    await db.end()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
