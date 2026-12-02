// Field and delete permissions through sync (review 2026-12-01; owner: the técnico only installs): a técnico's save of a
// client keeps its price and billing settings but takes the installation's fields; a técnico can't delete a client or a
// deployment; cobranza reads deployments but can't change them. Throwaway records (wdtest-fld-*) and accounts, removed
// at the end. Sessions minted like run.mjs does.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const fs = require("node:fs"), path = require("node:path")
const { execFileSync } = require("node:child_process")
const SP = process.env.SP, B = "http://localhost:3000"
const root = path.join(__dirname, "..")
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  const ids = {}
  for (const r of ["tecnico", "cobranza"]) ids[r] = (await db.query(`insert into team_members (name, pass_hash, admin, role) values ($1, 'x', false, $2) returning id`, ["Prueba Campo " + r, r])).rows[0].id
  try {
    // The sessions, made by the site's own code with the dev secrets (as run.mjs does for the admin one).
    const slash = (p) => p.split(path.sep).join("/")
    const lines = Object.entries(ids).map(([r, id]) => `  writeFileSync(${JSON.stringify(slash(path.join(SP, `cookie-${r}.txt`)))}, await auth.newSession(Date.now(), ${JSON.stringify(id)}))`)
    fs.writeFileSync(path.join(SP, "mint-roles.test.ts"), ['import { it } from "vitest"', 'import { writeFileSync } from "node:fs"', 'it("mint", async () => {', `  const auth = await import(${JSON.stringify(slash(path.join(root, "lib", "internal-auth.ts")))})`, ...lines, "})", ""].join("\n"))
    execFileSync(process.execPath, ["--env-file=.env.local", "node_modules/vitest/vitest.mjs", "run", "--root", SP, "--dir", SP, path.join(SP, "mint-roles.test.ts")], { cwd: root, stdio: "ignore" })
    const cookie = (r) => fs.readFileSync(path.join(SP, `cookie-${r}.txt`), "utf8")
    const sync = async (c, kind, changes) => (await fetch(B + "/api/interno/sync", { method: "POST", headers: { cookie: `gf_interno=${c}`, "content-type": "application/json", "x-interno-nombre": "Prueba" }, body: JSON.stringify({ kind, since: 0, changes }) })).json()
    const now = () => new Date().toISOString()
    const client = { id: "wdtest-fld-c", kind: "residencial", name: "Prueba Campos", phone: "", services: [{ id: "wdtest-fld-s", type: "internet", status: "activo", plan: "200M", monthly: 396, start: "2026-11-01", pppoeUser: "fld.user" }], createdAt: now(), updatedAt: now() }
    const site = { id: "wdtest-fld-site", name: "Sitio Campos", rent: 3500, createdAt: now(), updatedAt: now() }
    const put = async (c, kind, data, base, deleted = false) => (await sync(c, kind, [{ id: data.id, baseVersion: base, data: deleted ? null : data, deleted, editedAt: now() }])).results[0]
    console.log("admin creates:", JSON.stringify(await put(admin, "clients", client, null)), JSON.stringify(await put(admin, "sites", site, null)))
    const ver = async (t, id) => (await db.query(`select version, data, deleted_at from ${t} where id = $1`, [id])).rows[0]
    let v = await ver("clients", client.id)
    // Técnico: change the monthly price and billing settings.
    const cheap = { ...client, billingFrom: "2020-01", services: [{ ...client.services[0], monthly: 1, start: "2026-11-20", ontSn: "HWTC00000001" }], updatedAt: now() }
    console.log("tecnico edits price:", JSON.stringify(await put(cookie("tecnico"), "clients", cheap, v.version)))
    v = await ver("clients", client.id)
    console.log("  stored monthly:", v.data.services[0].monthly, "billingFrom:", JSON.stringify(v.data.billingFrom), "start:", v.data.services[0].start, "ontSn:", v.data.services[0].ontSn)
    console.log("tecnico deletes client:", JSON.stringify(await put(cookie("tecnico"), "clients", client, v.version, true)))
    v = await ver("clients", client.id)
    console.log("  deleted:", !!v.deleted_at)
    const s = await ver("sites", site.id)
    console.log("cobranza edits site:", JSON.stringify(await put(cookie("cobranza"), "sites", { ...site, rent: 1, updatedAt: now() }, s.version)))
    console.log("tecnico deletes site:", JSON.stringify(await put(cookie("tecnico"), "sites", site, (await ver("sites", site.id)).version, true)))
  } finally {
    for (const t of ["client_versions"]) await db.query(`delete from ${t} where client_id = 'wdtest-fld-c'`).catch(() => {})
    await db.query(`delete from clients where id = 'wdtest-fld-c'`)
    await db.query(`delete from site_versions where site_id = 'wdtest-fld-site'`).catch(() => {})
    await db.query(`delete from sites where id = 'wdtest-fld-site'`)
    console.log("cleanup accounts:", (await db.query(`delete from team_members where name like 'Prueba Campo %'`)).rowCount)
    await db.end()
  }
})()
