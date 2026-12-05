// Client search in the menu (owner 2026-12-05): from another page, "/" jumps to the box, a building + apartment finds
// the client, the arrow and Enter open it in Clientes; a técnico has no box. Throwaway client and account (wdtest-bus-*).
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const { chromium } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const { execFileSync } = require("node:child_process")
const SP = process.env.SP, B = "http://localhost:3000"
const root = path.join(__dirname, "..")
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const CID = "wdtest-bus-client"
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  const techId = (await db.query(`insert into team_members (name, pass_hash, admin, role) values ('Prueba Busqueda tecnico', 'x', false, 'tecnico') returning id`)).rows[0].id
  try {
    const slash = (p) => p.split(path.sep).join("/")
    fs.writeFileSync(
      path.join(SP, "mint-bus.test.ts"),
      ['import { it } from "vitest"', 'import { writeFileSync } from "node:fs"', 'it("mint", async () => {', `  const auth = await import(${JSON.stringify(slash(path.join(root, "lib", "internal-auth.ts")))})`, `  writeFileSync(${JSON.stringify(slash(path.join(SP, "cookie-bus-tec.txt")))}, await auth.newSession(Date.now(), ${JSON.stringify(techId)}))`, "})", ""].join("\n")
    )
    execFileSync(process.execPath, ["--env-file=.env.local", "node_modules/vitest/vitest.mjs", "run", "--root", SP, "--dir", SP, path.join(SP, "mint-bus.test.ts")], { cwd: root, stdio: "ignore" })
    const tech = fs.readFileSync(path.join(SP, "cookie-bus-tec.txt"), "utf8")
    const now = new Date().toISOString()
    const H = { cookie: `gf_interno=${admin}`, "content-type": "application/json", "x-interno-nombre": "Prueba%20WD" }
    await fetch(B + "/api/interno/sync", { method: "POST", headers: H, body: JSON.stringify({ kind: "clients", since: 0, changes: [{ id: CID, baseVersion: null, deleted: false, editedAt: now, data: { id: CID, kind: "residencial", name: "Búsqueda Prueba Zuñiga", building: "Residencial Búsqueda", apartment: "7B", whatsapp: "55 4321-9876", services: [], createdAt: now, updatedAt: now } }] }) })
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
    await p.goto(B + "/interno/admin/notas")
    const box = p.getByRole("searchbox", { name: "Buscar cliente" })
    await box.waitFor({ timeout: 20000 })
    await p.locator("body").click({ position: { x: 5, y: 5 } })
    await p.keyboard.press("/")
    console.log("slash focuses:", await box.evaluate((el) => el === document.activeElement))
    await p.keyboard.type("residencial busqueda 7b")
    const hit = p.getByRole("link", { name: /Búsqueda Prueba Zuñiga/ })
    await hit.waitFor({ timeout: 30000 })
    console.log("by phone:", await (async () => {
      await box.fill("4321 9876")
      return p.getByRole("link", { name: /Búsqueda Prueba Zuñiga/ }).count()
    })())
    console.log("none:", await (async () => {
      await box.fill("zzzz nadie")
      return p.getByText("Ningún cliente coincide.").count()
    })())
    await box.fill("zuniga")
    await hit.waitFor()
    console.log("overflow", await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    await box.press("ArrowDown")
    await p.keyboard.press("Enter")
    await p.waitForURL(/\/interno\/admin\/clientes\?c=/, { timeout: 20000 })
    console.log("opened:", new URL(p.url()).searchParams.get("c") === CID, "errors", JSON.stringify(errors))
    const tc = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX" })
    await tc.addCookies([{ name: "gf_interno", value: tech, domain: "localhost", path: "/" }])
    const t = await tc.newPage()
    await t.goto(B + "/interno/instalaciones")
    await t.waitForTimeout(4000)
    console.log("tecnico box:", await t.getByRole("searchbox", { name: "Buscar cliente" }).count())
    await b.close()
  } finally {
    await db.query(`delete from client_versions where client_id = $1`, [CID]).catch(() => {})
    await db.query(`delete from clients where id = $1`, [CID]).catch(() => {})
    console.log("cleanup:", (await db.query(`delete from team_members where id = $1`, [techId])).rowCount)
    await db.end()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
