// Pruebas en equipo (2026-12-02): admins only; the server's evidence turns a check green (a router "reported"); a pasted
// result is saved and read back; a write check on a router serving clients is refused; an office account is kept out.
// A throwaway router (Prueba Pruebas) and account, removed at the end.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const { chromium } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const { execFileSync } = require("node:child_process")
const SP = process.env.SP, B = "http://localhost:3000"
const root = path.join(__dirname, "..")
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  const officeId = (await db.query(`insert into team_members (name, pass_hash, admin, role) values ('Prueba Pruebas oficina', 'x', false, 'oficina') returning id`)).rows[0].id
  let routerId = ""
  try {
    const slash = (p) => p.split(path.sep).join("/")
    fs.writeFileSync(
      path.join(SP, "mint-pruebas.test.ts"),
      ['import { it } from "vitest"', 'import { writeFileSync } from "node:fs"', 'it("mint", async () => {', `  const auth = await import(${JSON.stringify(slash(path.join(root, "lib", "internal-auth.ts")))})`, `  writeFileSync(${JSON.stringify(slash(path.join(SP, "cookie-pruebas-oficina.txt")))}, await auth.newSession(Date.now(), ${JSON.stringify(officeId)}))`, "})", ""].join("\n")
    )
    execFileSync(process.execPath, ["--env-file=.env.local", "node_modules/vitest/vitest.mjs", "run", "--root", SP, "--dir", SP, path.join(SP, "mint-pruebas.test.ts")], { cwd: root, stdio: "ignore" })
    const office = fs.readFileSync(path.join(SP, "cookie-pruebas-oficina.txt"), "utf8")
    const H = { cookie: `gf_interno=${admin}`, "content-type": "application/json", "x-interno-nombre": "Prueba%20WD" }
    // A router that "reported" a minute ago.
    routerId = (await db.query(`insert into routers (id, site_id, name, key_hash, last_seen_at) values ('wdtest-pr-router', '', 'Prueba Pruebas', 'x', now() - interval '1 minute') returning id`)).rows[0].id
    const view = await (await fetch(B + `/api/interno/pruebas?equipo=${routerId}&rol=homelab`, { headers: H })).json()
    console.log("agent evidence:", view.evidence?.["agent-report"]?.ok, "routers listed:", view.routers.some((r) => r.id === routerId))
    const save = async (body) => {
      const r = await fetch(B + "/api/interno/pruebas", { method: "POST", headers: H, body: JSON.stringify(body) })
      return `${r.status} ${(await r.json().catch(() => ({}))).error ?? ""}`.trim()
    }
    console.log("save pasted:", await save({ action: "save", equipo: routerId, rol: "homelab", prueba: "flood-ping", veredicto: "pasa", salida: "  SENT RCVD MIN-RTT AVG-RTT MAX-RTT\n  50 50 0.3ms 0.4ms 1ms", nota: "wdtest" }))
    console.log("stored:", (await db.query(`select count(*)::int n from equipment_tests where router_id = $1 and check_id = 'flood-ping' and verdict = 'pasa'`, [routerId])).rows[0].n)
    console.log("write check on a client router:", await save({ action: "save", equipo: routerId, rol: "edificio", prueba: "cli-pieces", veredicto: "pasa" }))
    console.log("bad verdict:", await save({ action: "save", equipo: routerId, rol: "homelab", prueba: "flood-ping", veredicto: "ok" }))
    // A router serving a deployment: only as a building router.
    await db.query(`insert into routers (id, site_id, name, key_hash) values ('wdtest-pr-served', 'wdtest-pr-site', 'Prueba Pruebas edificio', 'x')`)
    console.log("served as lab:", await save({ action: "save", equipo: "wdtest-pr-served", rol: "homelab", prueba: "flood-ping", veredicto: "pasa" }), "as building:", await save({ action: "save", equipo: "wdtest-pr-served", rol: "edificio", prueba: "health-names", veredicto: "pasa" }))
    console.log("office api:", (await fetch(B + `/api/interno/pruebas`, { headers: { cookie: `gf_interno=${office}` } })).status)
    // The page, for the admin and for the office account.
    const b = await chromium.launch()
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX" })
    await ctx.addCookies([{ name: "gf_interno", value: admin, domain: "localhost", path: "/" }])
    await ctx.addInitScript((id) => {
      try {
        localStorage.setItem("pruebas.equipo", id)
        localStorage.setItem("pruebas.rol." + id, "homelab")
      } catch {}
    }, routerId)
    const p = await ctx.newPage()
    const errors = []
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 160)))
    await p.goto(B + "/interno/equipos-telecom/pruebas")
    await p.getByRole("heading", { name: "El agente reporta" }).waitFor({ timeout: 20000 })
    console.log("page: checks", await p.locator("article").count(), "flood-ping last:", await p.getByText(/Último resultado: Funciona/).count(), "overflow", await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "errors", JSON.stringify(errors))
    const oc = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX" })
    await oc.addCookies([{ name: "gf_interno", value: office, domain: "localhost", path: "/" }])
    const o = await oc.newPage()
    await o.goto(B + "/interno/equipos-telecom/pruebas")
    await o.waitForTimeout(3000)
    console.log("office page shows checks:", await o.locator("article").count())
    // A remembered router that was removed: back to choosing one (not stuck loading).
    const gone = await ctx.newPage()
    await gone.addInitScript(() => localStorage.setItem("pruebas.equipo", "wdtest-pr-gone"))
    await gone.goto(B + "/interno/equipos-telecom/pruebas")
    await gone.getByLabel("Equipo").waitFor({ timeout: 20000 })
    console.log("removed router: device", JSON.stringify(await gone.getByLabel("Equipo").inputValue()))
    await b.close()
  } finally {
    await db.query(`delete from equipment_tests where router_id = 'wdtest-pr-router'`).catch(() => {})
    await db.query(`delete from equipment_tests where router_id = 'wdtest-pr-served'`).catch(() => {})
    await db.query(`delete from routers where id in ('wdtest-pr-router', 'wdtest-pr-served')`).catch(() => {})
    console.log("cleanup:", (await db.query(`delete from team_members where id = $1`, [officeId])).rowCount)
    await db.end()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
