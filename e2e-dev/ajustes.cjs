// Ajustes (owner 2026-12-02): an admin's outage credit lowers the client's balance as the portal shows it (with the
// reason, never the internal note); Cobranza and Oficina can't create one; removing it puts the balance back.
// Throwaway client, link, adjustment and accounts (wdtest-aj-*), removed at the end.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const fs = require("node:fs"), path = require("node:path")
const { execFileSync } = require("node:child_process")
const SP = process.env.SP, B = "http://localhost:3000"
const root = path.join(__dirname, "..")
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const CID = "wdtest-aj-client"
const AID = "wdtest-aj-adj"
const month = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date()).slice(0, 7)
const change = (data, baseVersion = null, deleted = false) => ({ id: data.id, baseVersion, data: deleted ? null : data, deleted, editedAt: new Date().toISOString() })
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  const ids = {}
  for (const r of ["cobranza", "oficina"]) ids[r] = (await db.query(`insert into team_members (name, pass_hash, admin, role) values ($1, 'x', false, $2) returning id`, ["Prueba Ajustes " + r, r])).rows[0].id
  try {
    const slash = (p) => p.split(path.sep).join("/")
    const lines = Object.entries(ids).map(([r, id]) => `  writeFileSync(${JSON.stringify(slash(path.join(SP, `cookie-aj-${r}.txt`)))}, await auth.newSession(Date.now(), ${JSON.stringify(id)}))`)
    fs.writeFileSync(path.join(SP, "mint-aj.test.ts"), ['import { it } from "vitest"', 'import { writeFileSync } from "node:fs"', 'it("mint", async () => {', `  const auth = await import(${JSON.stringify(slash(path.join(root, "lib", "internal-auth.ts")))})`, ...lines, "})", ""].join("\n"))
    execFileSync(process.execPath, ["--env-file=.env.local", "node_modules/vitest/vitest.mjs", "run", "--root", SP, "--dir", SP, path.join(SP, "mint-aj.test.ts")], { cwd: root, stdio: "ignore" })
    const H = (cookie) => ({ cookie: `gf_interno=${cookie}`, "content-type": "application/json", "x-interno-nombre": "Prueba%20WD" })
    const sync = async (cookie, kind, ch) => {
      const r = await fetch(B + "/api/interno/sync", { method: "POST", headers: H(cookie), body: JSON.stringify({ kind, since: 0, changes: [ch] }) })
      return r.ok ? (await r.json()).results[0] : { status: r.status }
    }
    await db.query(`delete from report_hits where ip_hash like 'p:%'`)
    const now = new Date().toISOString()
    await sync(admin, "clients", change({ id: CID, kind: "residencial", name: "Prueba Ajustes", whatsapp: "5512345672", siteId: "", billingFrom: month, services: [{ id: "wdtest-aj-s", type: "internet", status: "activo", plan: "500M", monthly: 496, start: "2026-01-01" }], createdAt: now, updatedAt: now }))
    const link = await (await fetch(B + "/api/interno/portal", { method: "POST", headers: H(admin), body: JSON.stringify({ clientId: CID }) })).json()
    const portal = async () => (await (await fetch(B + "/api/mi-cuenta", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: link.link.token }) })).json()).view
    console.log("before: owed", (await portal()).balance.owed)
    const adj = { id: AID, clientId: CID, kind: "falla", amount: 50, from: month, to: "", reason: "Prueba falla", note: "nota interna", days: 3, by: "Prueba WD", createdAt: now, updatedAt: now }
    console.log("cobranza adds:", (await sync(fs.readFileSync(path.join(SP, "cookie-aj-cobranza.txt"), "utf8"), "ajustes", change({ ...adj, id: "wdtest-aj-x1" }))).reason ?? "saved?")
    console.log("oficina adds:", (await sync(fs.readFileSync(path.join(SP, "cookie-aj-oficina.txt"), "utf8"), "ajustes", change({ ...adj, id: "wdtest-aj-x2" }))).reason ?? "saved?")
    console.log("stored by others:", (await db.query(`select count(*)::int n from adjustments where id like 'wdtest-aj-x%'`)).rows[0].n)
    console.log("admin adds:", (await sync(admin, "ajustes", change(adj))).outcome)
    const v = await portal()
    console.log("after: owed", v.balance.owed, "lines", JSON.stringify(v.adjustments), "note shown", JSON.stringify(v).includes("nota interna"))
    const ver = (await db.query(`select version from adjustments where id = $1`, [AID])).rows[0].version
    console.log("admin removes:", (await sync(admin, "ajustes", change(adj, ver, true))).outcome)
    console.log("back: owed", (await portal()).balance.owed)
  } finally {
    await db.query(`delete from adjustment_versions where adjustment_id like 'wdtest-aj-%'`).catch(() => {})
    await db.query(`delete from adjustments where id like 'wdtest-aj-%'`).catch(() => {})
    await db.query(`delete from portal_links where client_id = $1`, [CID]).catch(() => {})
    await db.query(`delete from client_versions where client_id = $1`, [CID]).catch(() => {})
    await db.query(`delete from clients where id = $1`, [CID]).catch(() => {})
    console.log("cleanup accounts:", (await db.query(`delete from team_members where name like 'Prueba Ajustes %'`)).rowCount)
    await db.end()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
