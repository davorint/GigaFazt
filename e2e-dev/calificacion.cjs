// Ratings and referrals (owner 2026-12-05): the portal asks a client installed 10 days ago to rate the installation
// (not one installed long ago), takes it once, a low one is listed for the team; Cobranza can't read them; a client's
// "Recomendado por" shows on the referrer. Throwaway clients, links, ratings and account (wdtest-cal-*), removed at the end.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const { chromium } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const { execFileSync } = require("node:child_process")
const SP = process.env.SP, B = "http://localhost:3000"
const root = path.join(__dirname, "..")
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const NEW = "wdtest-cal-new", OLD = "wdtest-cal-old"
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  const cobId = (await db.query(`insert into team_members (name, pass_hash, admin, role) values ('Prueba Calificacion cobranza', 'x', false, 'cobranza') returning id`)).rows[0].id
  try {
    const slash = (p) => p.split(path.sep).join("/")
    fs.writeFileSync(
      path.join(SP, "mint-cal.test.ts"),
      ['import { it } from "vitest"', 'import { writeFileSync } from "node:fs"', 'it("mint", async () => {', `  const auth = await import(${JSON.stringify(slash(path.join(root, "lib", "internal-auth.ts")))})`, `  writeFileSync(${JSON.stringify(slash(path.join(SP, "cookie-cal-cob.txt")))}, await auth.newSession(Date.now(), ${JSON.stringify(cobId)}))`, "})", ""].join("\n")
    )
    execFileSync(process.execPath, ["--env-file=.env.local", "node_modules/vitest/vitest.mjs", "run", "--root", SP, "--dir", SP, path.join(SP, "mint-cal.test.ts")], { cwd: root, stdio: "ignore" })
    const cob = fs.readFileSync(path.join(SP, "cookie-cal-cob.txt"), "utf8")
    const H = (cookie) => ({ cookie: `gf_interno=${cookie}`, "content-type": "application/json", "x-interno-nombre": "Prueba%20WD" })
    const day = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date(Date.now() + d * 86400000))
    const now = new Date().toISOString()
    const client = (id, name, start, extra = {}) => ({ id, baseVersion: null, deleted: false, editedAt: now, data: { id, kind: "residencial", name, whatsapp: "5512345679", services: [{ id: `${id}-s`, type: "internet", status: "activo", plan: "500M", monthly: 496, start }], createdAt: now, updatedAt: now, ...extra } })
    await fetch(B + "/api/interno/sync", { method: "POST", headers: H(admin), body: JSON.stringify({ kind: "clients", since: 0, changes: [client(OLD, "Calificación Antiguo", day(-400)), client(NEW, "Calificación Nuevo", day(-10), { referredBy: OLD })] }) })
    await db.query(`delete from report_hits where ip_hash like 'p:%'`)
    const link = async (clientId) => (await (await fetch(B + "/api/interno/portal", { method: "POST", headers: H(admin), body: JSON.stringify({ clientId }) })).json()).link.token
    const view = async (token) => (await (await fetch(B + "/api/mi-cuenta", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) })).json()).view
    const [tNew, tOld] = [await link(NEW), await link(OLD)]
    console.log("asks:", (await view(tNew)).askRating, "old client:", (await view(tOld)).askRating)
    const rate = (token, stars, comment) => fetch(B + "/api/mi-cuenta/calificacion", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, stars, comment }) })
    console.log("bad stars:", (await rate(tNew, 9, "")).status)

    // The portal page: pick 2 stars and send.
    const b = await chromium.launch()
    const pc = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX" })
    const p = await pc.newPage()
    const errors = []
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 160)))
    await p.goto(`${B}/es/mi-cuenta#${tNew}`)
    const card = p.getByRole("region", { name: "¿Cómo fue tu instalación?" })
    await card.waitFor({ timeout: 20000 })
    await card.getByRole("radio", { name: "2 estrellas" }).check({ force: true })
    await card.getByLabel("¿Algo que quieras contarnos? (opcional)").fill("Tardaron en llegar")
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, clip: { x: 0, y: 0, width: 390, height: 1100 }, fullPage: true })
    await card.getByRole("button", { name: "Enviar" }).click()
    await p.getByText(/Alguien del equipo te va a contactar/).waitFor({ timeout: 15000 })
    console.log("portal sent, overflow", await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "errors", JSON.stringify(errors))
    console.log("again:", (await (await rate(tNew, 5, "")).json()).outcome, "asks after:", (await view(tNew)).askRating)

    const list = await (await fetch(B + "/api/interno/calificaciones", { headers: H(admin) })).json()
    const mine = list.ratings.find((r) => r.clientId === NEW)
    console.log("staff:", mine && `${mine.stars} ${mine.comment} ${mine.clientName}`, "cobranza:", (await fetch(B + "/api/interno/calificaciones", { headers: H(cob) })).status)

    // The referrer's page lists who they brought.
    const ac = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX" })
    await ac.addCookies([{ name: "gf_interno", value: admin, domain: "localhost", path: "/" }])
    await ac.addInitScript(() => {
      try {
        localStorage.setItem("gigafazt-nombre", "Prueba WD")
      } catch {}
    })
    const a = await ac.newPage()
    await a.goto(`${B}/interno/admin/clientes?c=${OLD}`)
    const brought = a.getByText(/Recomendó a 1 cliente/)
    await brought.waitFor({ timeout: 30000 })
    console.log("referrer shows:", await a.getByRole("link", { name: "Calificación Nuevo" }).count() > 0)
    await b.close()
  } finally {
    await db.query(`delete from ratings where client_id like 'wdtest-cal-%'`).catch(() => {})
    await db.query(`delete from portal_links where client_id like 'wdtest-cal-%'`).catch(() => {})
    await db.query(`delete from client_versions where client_id like 'wdtest-cal-%'`).catch(() => {})
    await db.query(`delete from clients where id like 'wdtest-cal-%'`).catch(() => {})
    console.log("cleanup accounts:", (await db.query(`delete from team_members where id = $1`, [cobId])).rowCount)
    await db.end()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
