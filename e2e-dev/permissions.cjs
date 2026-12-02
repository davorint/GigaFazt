// Role permissions through sync (owner 2026-12-01: "the technician's job is only to install what is previously assigned
// by the admins… he only needs to see the instalaciones tab"). A técnico: no clients; receives only the installations
// assigned to them and only the network part of their buildings; changes only a job's progress and adds only field
// elements; creates and deletes nothing. Cobranza reads deployments without changing them. Throwaway records
// (wdtest-fld-*) and accounts, removed at the end; sessions minted like run.mjs does.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const fs = require("node:fs"), path = require("node:path")
const { execFileSync } = require("node:child_process")
const SP = process.env.SP, B = "http://localhost:3000"
const root = path.join(__dirname, "..")
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const TECH = "Prueba Campo tecnico"
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  const ids = {}
  for (const r of ["tecnico", "cobranza", "oficina"]) ids[r] = (await db.query(`insert into team_members (name, pass_hash, admin, role) values ($1, 'x', false, $2) returning id`, ["Prueba Campo " + r, r])).rows[0].id
  try {
    // The sessions, made by the site's own code with the dev secrets (as run.mjs does for the admin one).
    const slash = (p) => p.split(path.sep).join("/")
    const lines = Object.entries(ids).map(([r, id]) => `  writeFileSync(${JSON.stringify(slash(path.join(SP, `cookie-${r}.txt`)))}, await auth.newSession(Date.now(), ${JSON.stringify(id)}))`)
    fs.writeFileSync(path.join(SP, "mint-roles.test.ts"), ['import { it } from "vitest"', 'import { writeFileSync } from "node:fs"', 'it("mint", async () => {', `  const auth = await import(${JSON.stringify(slash(path.join(root, "lib", "internal-auth.ts")))})`, ...lines, "})", ""].join("\n"))
    execFileSync(process.execPath, ["--env-file=.env.local", "node_modules/vitest/vitest.mjs", "run", "--root", SP, "--dir", SP, path.join(SP, "mint-roles.test.ts")], { cwd: root, stdio: "ignore" })
    const cookie = (r) => fs.readFileSync(path.join(SP, `cookie-${r}.txt`), "utf8")
    const call = async (c, kind, changes) => {
      const r = await fetch(B + "/api/interno/sync", { method: "POST", headers: { cookie: `gf_interno=${c}`, "content-type": "application/json", "x-interno-nombre": "Prueba" }, body: JSON.stringify({ kind, since: 0, changes }) })
      return r.ok ? r.json() : { status: r.status }
    }
    const now = () => new Date().toISOString()
    const put = async (c, kind, data, base, deleted = false) => {
      const r = await call(c, kind, [{ id: data.id, baseVersion: base, data: deleted ? null : data, deleted, editedAt: now() }])
      return r.results ? r.results[0] : r
    }
    const ver = async (t, id) => (await db.query(`select version, data, deleted_at from ${t} where id = $1`, [id])).rows[0]
    const node = { id: "wdtest-fld-n1", kind: "plc", ratio: "1:8", parent: { portId: "wdtest-fld-p1", nodeId: "", output: 0 }, origin: "diseño", reviewed: true }
    const site = { id: "wdtest-fld-site", name: "Sitio Campos", rentMonthly: 3500, keys: "Portería", rooms: [{ id: "wdtest-fld-r1", name: "Cuarto", ports: [{ id: "wdtest-fld-p1", port: "0/1/0" }] }], optical: [node], createdAt: now(), updatedAt: now() }
    const other = { ...site, id: "wdtest-fld-site2", name: "Otro Sitio", optical: [] }
    const mine = { id: "wdtest-fld-j1", type: "departamento", siteId: site.id, apartment: "302", installers: [TECH], date: "2026-12-01", status: "abierta", updatedAt: now() }
    const theirs = { ...mine, id: "wdtest-fld-j2", siteId: other.id, installers: ["Otra Persona"] }
    const client = { id: "wdtest-fld-c", kind: "residencial", name: "Prueba Campos", services: [], createdAt: now(), updatedAt: now() }
    console.log("admin creates:", [await put(admin, "sites", site, null), await put(admin, "sites", other, null), await put(admin, "instalaciones", mine, null), await put(admin, "instalaciones", theirs, null), await put(admin, "clients", client, null)].map((r) => r.outcome).join(","))
    const T = cookie("tecnico")
    console.log("tecnico clients:", JSON.stringify(await call(T, "clients", [])))
    const jobs = (await call(T, "instalaciones", [])).records.filter((r) => r.id.startsWith("wdtest-fld-"))
    console.log("tecnico jobs:", JSON.stringify(jobs.map((r) => [r.id, r.deleted])))
    const sites = (await call(T, "sites", [])).records.filter((r) => r.id.startsWith("wdtest-fld-"))
    const view = sites.find((r) => r.id === site.id)
    console.log("tecnico sites:", JSON.stringify(sites.map((r) => [r.id, r.deleted])), "rent:", view?.data?.rentMonthly ?? null, "keys:", JSON.stringify(view?.data?.keys ?? ""), "ports:", view?.data?.rooms?.[0]?.ports?.length)
    let v = await ver("installations", mine.id)
    console.log("tecnico finishes job:", JSON.stringify(await put(T, "instalaciones", { ...mine, apartment: "999", installers: [TECH, "Otro"], status: "terminada", closedBy: TECH, closedAt: now(), notes: "listo", updatedAt: now() }, v.version)))
    v = await ver("installations", mine.id)
    console.log("  stored:", JSON.stringify({ apartment: v.data.apartment, installers: v.data.installers, status: v.data.status, notes: v.data.notes }))
    console.log("tecnico edits another's job:", JSON.stringify(await put(T, "instalaciones", { ...theirs, notes: "x" }, (await ver("installations", theirs.id)).version)))
    console.log("tecnico creates job:", JSON.stringify(await put(T, "instalaciones", { ...mine, id: "wdtest-fld-j3" }, null)))
    console.log("tecnico deletes job:", JSON.stringify(await put(T, "instalaciones", mine, v.version, true)))
    const field = { id: "wdtest-fld-n2", kind: "caja", parent: { portId: "", nodeId: node.id, output: 1 }, origin: "diseño", reviewed: true }
    console.log("tecnico adds field element:", JSON.stringify(await put(T, "sites", { ...view.data, name: "Cambiado", optical: [...view.data.optical, field] }, (await ver("sites", site.id)).version)))
    const s = (await ver("sites", site.id)).data
    console.log("  stored:", JSON.stringify({ name: s.name, rent: s.rentMonthly, keys: s.keys, added: s.optical.find((n) => n.id === field.id) ? [s.optical.find((n) => n.id === field.id).origin, s.optical.find((n) => n.id === field.id).reviewed] : null }))
    console.log("tecnico deletes site:", JSON.stringify(await put(T, "sites", site, (await ver("sites", site.id)).version, true)))
    // Instalaciones' own routes: a técnico reads and posts only their jobs (refusals come before anything is stored).
    const H = { cookie: `gf_interno=${T}`, "x-interno-nombre": "Prueba" }
    console.log("readings of own job:", (await fetch(B + `/api/interno/instalaciones/lecturas?instalacion=${mine.id}`, { headers: H })).status, "another's:", (await fetch(B + `/api/interno/instalaciones/lecturas?instalacion=${theirs.id}`, { headers: H })).status, "a building's:", (await fetch(B + `/api/interno/instalaciones/lecturas?sitio=${site.id}`, { headers: H })).status)
    const post = async (job) => {
      const f = new FormData()
      for (const [k, v] of Object.entries({ id: "wdtest-fld-read", instalacion: job, sitio: site.id, elemento: node.id, salida: "1", en: "salida", onda: "1490", medido: now(), omitido: "1", motivo: "prueba" })) f.set(k, v)
      const r = await fetch(B + "/api/interno/instalaciones/lectura", { method: "POST", headers: H, body: f })
      return `${r.status} ${(await r.json().catch(() => ({}))).error ?? ""}`.trim()
    }
    console.log("reading to another's job:", await post(theirs.id), "to a missing job:", await post("wdtest-fld-nojob"), "stored:", (await db.query(`select count(*)::int n from install_readings where id = 'wdtest-fld-read'`)).rows[0].n)
    // No admin account on dev: still, a técnico can't make one (only the shared password makes the first).
    const made = await fetch(B + "/api/interno/equipo", { method: "POST", headers: { cookie: `gf_interno=${T}`, "content-type": "application/json" }, body: JSON.stringify({ name: "Prueba Campo Jefe", password: "una-clave-larga-123", admin: true }) })
    console.log("tecnico makes an admin:", made.status, "made:", (await db.query(`select count(*)::int n from team_members where name = 'Prueba Campo Jefe'`)).rows[0].n)
    // Router changes are admins' (owner 2026-11-21): an office account can't add one or point one somewhere else.
    const O = { cookie: `gf_interno=${cookie("oficina")}`, "content-type": "application/json", "x-interno-nombre": "Prueba" }
    const rt = async (url, body) => { const r = await fetch(B + url, { method: "POST", headers: O, body: JSON.stringify(body) }); return `${r.status} ${(await r.json().catch(() => ({}))).error ?? ""}`.trim() }
    console.log("oficina adds router:", await rt("/api/interno/routers", { action: "create", name: "Prueba Campo R" }), "rotates:", await rt("/api/interno/routers", { action: "rotate", id: "wdtest-fld-router" }), "moves access:", await rt("/api/interno/routers/rest", { action: "save", id: "wdtest-fld-router", host: "example.org", fingerprint: "AA" }))
    // Record history follows the role's kinds: Cobranza reads clients' history, not contracts' or bills to pay.
    const hist = async (kind) => (await fetch(B + `/api/interno/historial?kind=${kind}&borrados=1`, { headers: { cookie: `gf_interno=${cookie("cobranza")}` } })).status
    console.log("cobranza history clients:", await hist("clients"), "contratos:", await hist("contratos"), "porpagar:", await hist("porpagar"))
    console.log("cobranza edits site:", JSON.stringify(await put(cookie("cobranza"), "sites", { ...site, name: "x", updatedAt: now() }, (await ver("sites", site.id)).version)))
  } finally {
    for (const id of ["wdtest-fld-j1", "wdtest-fld-j2", "wdtest-fld-j3"]) {
      await db.query(`delete from installation_versions where installation_id = $1`, [id]).catch(() => {})
      await db.query(`delete from installations where id = $1`, [id]).catch(() => {})
    }
    for (const id of ["wdtest-fld-site", "wdtest-fld-site2"]) {
      await db.query(`delete from site_versions where site_id = $1`, [id]).catch(() => {})
      await db.query(`delete from sites where id = $1`, [id]).catch(() => {})
    }
    await db.query(`delete from client_versions where client_id = 'wdtest-fld-c'`).catch(() => {})
    await db.query(`delete from clients where id = 'wdtest-fld-c'`).catch(() => {})
    await db.query(`delete from routers where name = 'Prueba Campo R'`).catch(() => {})
    console.log("cleanup accounts:", (await db.query(`delete from team_members where name like 'Prueba Campo %'`)).rowCount)
    await db.end()
  }
})().catch((e) => { console.error(e); process.exit(1) })
