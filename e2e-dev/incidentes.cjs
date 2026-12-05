// Incidentes (owner 2026-12-05): a fiber cut recorded by hand for one tower reaches only that tower's clients (portal
// banner), a planned maintenance shows ahead of time, Cobranza reads but can't record, a detected outage keeps its
// times, and the admin's credit from the page makes one Ajuste per affected client (once) and marks the incident.
// Throwaway site, clients, incidents and account (wdtest-inc-*), removed at the end.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const { chromium } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const { execFileSync } = require("node:child_process")
const SP = process.env.SP, B = "http://localhost:3000"
const root = path.join(__dirname, "..")
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const SITE = "wdtest-inc-site"
const change = (data) => ({ id: data.id, baseVersion: null, data, deleted: false, editedAt: new Date().toISOString() })
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  const cobId = (await db.query(`insert into team_members (name, pass_hash, admin, role) values ('Prueba Incidentes cobranza', 'x', false, 'cobranza') returning id`)).rows[0].id
  try {
    const slash = (p) => p.split(path.sep).join("/")
    fs.writeFileSync(
      path.join(SP, "mint-inc.test.ts"),
      ['import { it } from "vitest"', 'import { writeFileSync } from "node:fs"', 'it("mint", async () => {', `  const auth = await import(${JSON.stringify(slash(path.join(root, "lib", "internal-auth.ts")))})`, `  writeFileSync(${JSON.stringify(slash(path.join(SP, "cookie-inc-cob.txt")))}, await auth.newSession(Date.now(), ${JSON.stringify(cobId)}))`, "})", ""].join("\n")
    )
    execFileSync(process.execPath, ["--env-file=.env.local", "node_modules/vitest/vitest.mjs", "run", "--root", SP, "--dir", SP, path.join(SP, "mint-inc.test.ts")], { cwd: root, stdio: "ignore" })
    const cob = fs.readFileSync(path.join(SP, "cookie-inc-cob.txt"), "utf8")
    const H = (cookie) => ({ cookie: `gf_interno=${cookie}`, "content-type": "application/json", "x-interno-nombre": "Prueba%20WD" })
    const now = new Date().toISOString()
    const sync = (kind, data) => fetch(B + "/api/interno/sync", { method: "POST", headers: H(admin), body: JSON.stringify({ kind, since: 0, changes: [change(data)] }) })
    await sync("sites", { id: SITE, name: "Torre Incidentes Prueba", address: "Av. Prueba 40", municipality: "Cuernavaca", towers: [{ id: "wdtest-inc-t1", name: "Torre A", floors: 4, apartments: 8, perFloor: [] }, { id: "wdtest-inc-t2", name: "Torre B", floors: 4, apartments: 8, perFloor: [] }], createdAt: now, updatedAt: now })
    const svc = (id) => [{ id, type: "internet", status: "activo", plan: "500M", monthly: 496, start: "2026-01-01" }]
    await sync("clients", { id: "wdtest-inc-c1", kind: "residencial", name: "Incidente Uno", whatsapp: "5512345673", siteId: SITE, towerId: "wdtest-inc-t1", apartment: "101", services: svc("wdtest-inc-s1"), createdAt: now, updatedAt: now })
    await sync("clients", { id: "wdtest-inc-c2", kind: "residencial", name: "Incidente Dos", whatsapp: "5512345674", siteId: SITE, towerId: "wdtest-inc-t2", apartment: "201", services: svc("wdtest-inc-s2"), createdAt: now, updatedAt: now })
    const post = async (cookie, body) => {
      const r = await fetch(B + "/api/interno/incidentes", { method: "POST", headers: H(cookie), body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({}))
      return { status: r.status, ...j }
    }
    await db.query(`delete from report_hits where ip_hash like 'p:%'`)
    const link = async (clientId) => (await (await fetch(B + "/api/interno/portal", { method: "POST", headers: H(admin), body: JSON.stringify({ clientId }) })).json()).link.token
    const portal = async (token) => (await (await fetch(B + "/api/mi-cuenta", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) })).json()).view.outage
    const [t1, t2] = [await link("wdtest-inc-c1"), await link("wdtest-inc-c2")]

    const hourAgo = new Date(Date.now() - 3600000).toISOString()
    const cut = await post(admin, { action: "create", siteId: SITE, cause: "fibra", startedAt: hourAgo, endedAt: "", scope: "torres", towerIds: ["wdtest-inc-t1"], ticket: "", note: "wdtest" })
    console.log("create:", cut.status, cut.incident?.kind, cut.incident?.scope)
    console.log("cobranza records:", (await post(cob, { action: "create", siteId: SITE, cause: "fibra", startedAt: hourAgo })).status, "reads:", (await fetch(B + "/api/interno/incidentes", { headers: H(cob) })).status)
    console.log("bad input:", (await post(admin, { action: "create", siteId: SITE, cause: "lluvia", startedAt: hourAgo })).error)
    const p1 = await portal(t1), p2 = await portal(t2)
    console.log("portal tower A:", !!p1, p1?.maintenance, "tower B:", !!p2)

    // A detected outage: its times are the routers'.
    const det = (await db.query(`insert into outages (router_id, site_id, kind, started_at, ended_at) values ('wdtest-inc-router', $1, 'sesiones', now() - interval '3 hours', now() - interval '2 hours') returning id`, [SITE])).rows[0].id
    console.log("detected start change:", (await post(admin, { action: "update", id: String(det), startedAt: hourAgo })).error, "cause:", (await post(admin, { action: "update", id: String(det), cause: "energia" })).incident?.cause)
    console.log("detected remove:", (await post(admin, { action: "remove", id: String(det) })).error)

    // Planned maintenance in two days: shown ahead, to the whole deployment.
    await post(admin, { action: "update", id: cut.incident.id, endedAt: new Date().toISOString() })
    const later = (h) => new Date(Date.now() + h * 3600000).toISOString()
    const maint = await post(admin, { action: "create", siteId: SITE, cause: "mantenimiento", startedAt: later(48), endedAt: later(50), scope: "sitio" })
    const m2 = await portal(t2)
    console.log("planned in portal:", m2?.maintenance, m2?.upcoming)
    console.log("remove planned:", (await post(admin, { action: "remove", id: maint.incident.id })).ok)

    // The admin credits the fiber cut from the page: 3 days, only tower A's client.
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
    await p.goto(B + "/interno/software/wispdavor/incidentes")
    await p.getByLabel("Mostrar").selectOption("todas")
    const card = p.locator("article", { hasText: "Torre Incidentes Prueba · Corte o daño de fibra" })
    await card.waitFor({ timeout: 30000 })
    console.log("card:", (await card.innerText()).includes("torres: Torre A"), (await card.innerText()).includes("1 cliente afectado"))
    await card.getByRole("button", { name: "Acreditar a los clientes" }).click()
    await card.getByRole("textbox", { name: "Días", exact: true }).fill("3")
    await card.getByLabel("Motivo (lo ve el cliente)").fill("Falla en tu torre")
    await card.getByRole("button", { name: "Crear los ajustes" }).click()
    await card.getByText(/1 ajuste creado/).waitFor({ timeout: 15000 })
    let rows = []
    for (let i = 0; i < 30 && !rows.length; i++) {
      rows = (await db.query(`select client_id, kind, data->>'amount' as amount from adjustments where deleted_at is null and data->>'note' = $1`, [`Incidente #${cut.incident.id}`])).rows
      if (!rows.length) await p.waitForTimeout(1000)
    }
    console.log("adjustments:", JSON.stringify(rows.map((r) => [r.client_id, r.kind, Number(r.amount)])))
    const after = (await db.query(`select credited_count from outages where id = $1`, [cut.incident.id])).rows[0].credited_count
    await card.getByRole("button", { name: "Acreditar a los clientes" }).click()
    console.log("credited:", after, "again:", await card.getByText(/ya tienen su ajuste/).count(), "remove credited:", (await post(admin, { action: "remove", id: cut.incident.id })).error)
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, fullPage: true })
    console.log("page overflow", await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "errors", JSON.stringify(errors))
    await b.close()
  } finally {
    await db.query(`delete from adjustment_versions where adjustment_id in (select id from adjustments where client_id like 'wdtest-inc-%')`).catch(() => {})
    await db.query(`delete from adjustments where client_id like 'wdtest-inc-%'`).catch(() => {})
    await db.query(`delete from outages where site_id = $1 or router_id = 'wdtest-inc-router'`, [SITE]).catch(() => {})
    await db.query(`delete from portal_links where client_id like 'wdtest-inc-%'`).catch(() => {})
    await db.query(`delete from client_versions where client_id like 'wdtest-inc-%'`).catch(() => {})
    await db.query(`delete from clients where id like 'wdtest-inc-%'`).catch(() => {})
    await db.query(`delete from site_versions where site_id = $1`, [SITE]).catch(() => {})
    await db.query(`delete from sites where id = $1`, [SITE]).catch(() => {})
    console.log("cleanup accounts:", (await db.query(`delete from team_members where id = $1`, [cobId])).rowCount)
    await db.end()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
