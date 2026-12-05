// Ventas (owner 2026-12-05): an /empresas brief arrives as a web opportunity; a building added today moves from
// Prospecto to Levantamiento when its survey starts and shows on Hoy as a follow-up; an opportunity moves stage;
// Cobranza can't sync either kind. Throwaway records and account (wdtest / "Ventas Prueba"), removed at the end.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const { chromium } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const { execFileSync } = require("node:child_process")
const SP = process.env.SP, B = "http://localhost:3000"
const root = path.join(__dirname, "..")
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const COMPANY = "Empresa Ventas Prueba"
const BUILDING = "Torre Ventas Prueba"
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  const cobId = (await db.query(`insert into team_members (name, pass_hash, admin, role) values ('Prueba Ventas cobranza', 'x', false, 'cobranza') returning id`)).rows[0].id
  try {
    const slash = (p) => p.split(path.sep).join("/")
    fs.writeFileSync(
      path.join(SP, "mint-ven.test.ts"),
      ['import { it } from "vitest"', 'import { writeFileSync } from "node:fs"', 'it("mint", async () => {', `  const auth = await import(${JSON.stringify(slash(path.join(root, "lib", "internal-auth.ts")))})`, `  writeFileSync(${JSON.stringify(slash(path.join(SP, "cookie-ven-cob.txt")))}, await auth.newSession(Date.now(), ${JSON.stringify(cobId)}))`, "})", ""].join("\n")
    )
    execFileSync(process.execPath, ["--env-file=.env.local", "node_modules/vitest/vitest.mjs", "run", "--root", SP, "--dir", SP, path.join(SP, "mint-ven.test.ts")], { cwd: root, stdio: "ignore" })
    const cob = fs.readFileSync(path.join(SP, "cookie-ven-cob.txt"), "utf8")
    await db.query(`delete from report_hits where ip_hash like 'op:%'`)

    // The public brief.
    const r = await fetch(B + "/api/oportunidades", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ company: COMPANY, needs: ["internet", "wifi"], summary: "Hola, quiero cotizar un proyecto:\n• Qué necesito: Internet, Wi-Fi" }) })
    const kept = await r.json()
    const row = (await db.query(`select stage, data->>'source' as source, data->>'need' as need from opportunities where company = $1 and deleted_at is null`, [COMPANY])).rows[0]
    console.log("brief:", r.status, kept.kept, row && `${row.stage} ${row.source} ${row.need}`, "junk:", (await fetch(B + "/api/oportunidades", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ needs: ["hack"], summary: "x" }) })).status)

    // Cobranza doesn't get these kinds.
    const cobSync = await fetch(B + "/api/interno/sync", { method: "POST", headers: { cookie: `gf_interno=${cob}`, "content-type": "application/json", "x-interno-nombre": "Prueba%20WD" }, body: JSON.stringify({ kind: "oportunidades", since: 0, changes: [] }) })
    console.log("cobranza sync:", cobSync.status)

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
    await p.goto(B + "/interno/admin/ventas")
    await p.getByRole("button", { name: "Agregar edificio" }).click()
    const form = p.getByRole("group", { name: "Agregar edificio" })
    await form.getByLabel("Nombre del edificio").fill(BUILDING)
    await form.getByLabel("Contacto", { exact: true }).fill("Admin Prueba")
    await form.getByLabel("Puesto (administrador, comité…)").fill("Administrador")
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date())
    await form.getByLabel("Próximo seguimiento").fill(today)
    await form.getByRole("button", { name: "Guardar" }).click()
    const card = p.locator("article", { hasText: BUILDING })
    await card.waitFor({ timeout: 15000 })
    const stageOf = async () => (await p.locator("section", { has: card }).locator("h2").textContent()).split("·")[0].trim()
    console.log("added:", await stageOf(), (await card.innerText()).includes("toca seguimiento"))
    await card.getByRole("button", { name: "Empezar levantamiento" }).click()
    await p.waitForURL(/\/interno\/levantamientos\?l=/, { timeout: 20000 })
    await p.goto(B + "/interno/admin/ventas")
    await card.waitFor({ timeout: 15000 })
    console.log("after survey:", await stageOf())
    // Hoy lists the follow-up.
    await p.goto(B + "/interno")
    const hoy = p.locator("section", { has: p.getByRole("heading", { name: /Seguimientos de ventas/ }) }).last()
    await hoy.waitFor({ timeout: 20000 })
    console.log("hoy:", (await hoy.innerText()).includes(`Edificio ${BUILDING}`))
    // The web opportunity: moved to Contactado.
    await p.goto(B + "/interno/admin/ventas?vista=empresas")
    const opp = p.locator("article", { hasText: COMPANY })
    await opp.waitFor({ timeout: 20000 })
    console.log("web badge:", await opp.getByText("SITIO WEB").count())
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, fullPage: true })
    await opp.getByLabel("Etapa").selectOption("contactado")
    let stage = ""
    for (let i = 0; i < 30 && stage !== "contactado"; i++) {
      await p.waitForTimeout(1000)
      stage = (await db.query(`select stage from opportunities where company = $1`, [COMPANY])).rows[0]?.stage
    }
    console.log("moved:", stage, "overflow", await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "errors", JSON.stringify(errors))
    await b.close()
  } finally {
    await db.query(`delete from opportunity_versions where opportunity_id in (select id from opportunities where company = $1)`, [COMPANY]).catch(() => {})
    await db.query(`delete from opportunities where company = $1`, [COMPANY]).catch(() => {})
    await db.query(`delete from prospect_versions where prospect_id in (select id from prospects where name = $1)`, [BUILDING]).catch(() => {})
    await db.query(`delete from prospects where name = $1`, [BUILDING]).catch(() => {})
    await db.query(`delete from survey_versions where survey_id in (select id from surveys where data->'ident'->>'name' = $1)`, [BUILDING]).catch(() => {})
    await db.query(`delete from surveys where data->'ident'->>'name' = $1`, [BUILDING]).catch(() => {})
    await db.query(`delete from report_hits where ip_hash like 'op:%'`).catch(() => {})
    console.log("cleanup accounts:", (await db.query(`delete from team_members where id = $1`, [cobId])).rowCount)
    await db.end()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
