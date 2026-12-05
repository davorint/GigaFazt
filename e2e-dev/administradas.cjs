// Redes administradas end to end on dev (2026-12-05): a managed site, its edge router (script with the managed part),
// reports with device pings (states, the router's list fixed with monadd/mondel, down after two misses), a silent edge
// router that opens no deployment outage, logins (admins reveal and are logged; others never get values), roles, and
// the page at 390 and 1440. Cleans up after itself.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const fs = require("node:fs"), path = require("node:path")
const SP = process.env.SP, BASE = "http://localhost:3000"
const cookie = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const H = { cookie: `gf_interno=${cookie}`, "content-type": "application/json", "x-interno-nombre": "Prueba" }
const W = require("../messages/internal/wispdavor.es.json").wispdavor.routers
const EDIT = W.edit, PPPOE = W.pppoe
const SITE = "wdtest-adm-site", D1 = "wdtest-adm-d1", D2 = "wdtest-adm-d2", LAN = "wdtest-adm-lan"

const site = (over = {}) => {
  const now = new Date().toISOString()
  return {
    id: SITE,
    name: "Hotel Prueba WD",
    alerts: false,
    lans: [{ id: LAN, name: "Oficinas", subnet: "192.168.1.0/24", slot: 0 }],
    devices: [
      { id: D1, kind: "ap", ip: "192.168.1.20", location: "Lobby", mac: "24:5a:4c:00:00:01" },
      { id: D2, kind: "switch", ip: "192.168.1.30", model: "CRS326" },
    ],
    createdAt: now,
    updatedAt: now,
    ...over,
  }
}

;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  // Leftovers of a run that stopped half way.
  {
    const old = (await db.query(`select id from routers where managed_site_id = $1 or name = 'Prueba Adm Otro'`, [SITE])).rows.map((r) => r.id)
    for (const sql of [`delete from router_actions where router_id = any($1)`, `delete from router_tunnels where router_id = any($1)`, `delete from routers where id = any($1)`]) await db.query(sql, [old])
    for (const t of ["managed_device_state", "managed_pings_5m", "managed_seen", "managed_secret_views", "managed_files"]) await db.query(`delete from ${t} where site_id = $1`, [SITE])
    const c = await db.connect()
    try { await c.query("begin"); await c.query("alter table managed_secrets disable trigger managed_secrets_no_change"); await c.query(`delete from managed_secrets where site_id = $1`, [SITE]); await c.query("alter table managed_secrets enable trigger managed_secrets_no_change"); await c.query("commit") } finally { c.release() }
    await db.query(`delete from team_members where name like 'Prueba Adm %'`)
    await db.query(`delete from managed_site_versions where managed_site_id = $1`, [SITE])
    await db.query(`delete from managed_sites where id = $1`, [SITE])
  }
  for (let i = 0; i < 40; i++) { try { await fetch(BASE + "/es"); break } catch { await new Promise((r) => setTimeout(r, 1000)) } }
  const now = new Date().toISOString()
  const synced = await fetch(BASE + "/api/interno/sync", { method: "POST", headers: H, body: JSON.stringify({ kind: "administradas", since: 0, changes: [{ id: SITE, baseVersion: null, data: site(), deleted: false, editedAt: now }] }) })
  console.log("site synced:", synced.status)

  // The edge router.
  const made = await fetch(BASE + "/api/interno/administradas/router", { method: "POST", headers: H, body: JSON.stringify({ sitio: SITE }) })
  const c = await made.json()
  console.log("router:", made.status, "managed agent:", /list=wd-monitor/.test(c.agent ?? ""), "tunnel n:", typeof c.n)
  console.log("second router:", (await fetch(BASE + "/api/interno/administradas/router", { method: "POST", headers: H, body: JSON.stringify({ sitio: SITE }) })).status)
  const rid = c.routerId
  const auth = "Bearer " + c.agent.match(/Bearer ([^"]+)"/)[1]
  const post = (body) => fetch(BASE + "/api/routers/agente", { method: "POST", headers: { authorization: auth, "content-type": "text/plain" }, body }).then((r) => r.status)
  const states = async () => (await db.query(`select device_id, up, misses from managed_device_state where site_id = $1 and device_id like 'wdtest-%' order by device_id`, [SITE])).rows.map((r) => `${r.device_id.slice(-2)}:${r.up ? "up" : "down"}:${r.misses}`)
  const actions = async () => (await db.query(`select kind, "user", arg1 from router_actions where router_id = $1 and kind in ('monadd','mondel') order by id`, [rid])).rows.map((r) => `${r.kind} ${r.user}${r.arg1 ? " " + r.arg1.slice(-2) : ""}`)

  // First report: D1 answers, D2 isn't on the router's list yet, .99 is a leftover.
  console.log("first:", await post("p;192.168.1.20;2;2;0.8\np;192.168.1.99;2;2;1\ng;10.50.0.1;5;5;3"), JSON.stringify(await states()), JSON.stringify(await actions()))
  console.log("stray pings ignored and removed:", JSON.stringify(await actions()))
  await post("p;192.168.1.20;2;0;\np;192.168.1.30;2;2;0.5\ng;10.50.0.1;5;5;3")
  console.log("one miss:", JSON.stringify(await states()))
  await post("p;192.168.1.20;2;0;\np;192.168.1.30;2;2;0.5\ng;10.50.0.1;5;5;3")
  console.log("two misses:", JSON.stringify(await states()))
  const packed = (await db.query(`select count(*)::int as n from managed_pings_5m where site_id = $1`, [SITE])).rows[0].n
  console.log("history rows:", packed)

  // Silence: the edge router stops reporting; a deployment router's visit runs the sweeps.
  await db.query(`update routers set last_seen_at = now() - interval '30 minutes' where id = $1`, [rid])
  const other = await (await fetch(BASE + "/api/interno/routers", { method: "POST", headers: H, body: JSON.stringify({ action: "create", name: "Prueba Adm Otro", siteId: "", pppoe: false }) })).json()
  const oauth = "Bearer " + other.script.match(/Bearer ([^"]+)"/)[1]
  await fetch(BASE + "/api/routers/agente", { method: "POST", headers: { authorization: oauth, "content-type": "text/plain" }, body: "" })
  const outages = (await db.query(`select count(*)::int as n from outages where router_id = $1`, [rid])).rows[0].n
  const silent = (await db.query(`select up from managed_device_state where site_id = $1 and device_id = 'router'`, [SITE])).rows[0]
  console.log("silent managed router opens no outage:", outages, "marked silent:", silent ? !silent.up : null)
  const mon = await (await fetch(BASE + "/api/interno/monitoreo", { headers: H })).json()
  console.log("in monitoreo:", (mon.routers ?? []).filter((r) => r.id === rid).length)
  await post("p;192.168.1.20;2;2;0.8\np;192.168.1.30;2;2;0.5\ng;10.50.0.1;5;5;3")
  const back = (await db.query(`select up from managed_device_state where site_id = $1 and device_id = 'router'`, [SITE])).rows[0]
  console.log("router back:", back?.up, "states:", JSON.stringify(await states()))

  // Discovery: a report after "discover" carries ARP, leases and neighbors.
  await post(["p;192.168.1.20;2;2;0.8", "p;192.168.1.30;2;2;0.5", "a;24:5a:4c:00:00:09;192.168.1.40;bridge", "n;24:5A:4C:00:00:09;192.168.1.40;ether3;AP-Piso2;UniFi", "a;02:11:22:33:44:55;192.168.1.100;bridge"].join("\n"))
  const seen = (await db.query(`select mac, identity, neighbor from managed_seen where site_id = $1 order by mac`, [SITE])).rows.map((r) => `${r.mac}:${r.identity}:${r.neighbor}`)
  console.log("seen:", JSON.stringify(seen))
  fs.writeFileSync(path.join(SP, "wd-adm.json"), JSON.stringify({ rid, other: other.router.id }))

  // Logins: role accounts (Oficina, Cobranza, Técnico) next to the admin session.
  const { execFileSync } = require("node:child_process")
  const root = path.join(__dirname, "..")
  const ids = {}
  for (const r of ["oficina", "cobranza", "tecnico"]) ids[r] = (await db.query(`insert into team_members (name, pass_hash, admin, role) values ($1, 'x', false, $2) returning id`, ["Prueba Adm " + r, r])).rows[0].id
  const slash = (p) => p.split(path.sep).join("/")
  fs.writeFileSync(path.join(SP, "mint-adm.test.ts"), ['import { it } from "vitest"', 'import { writeFileSync } from "node:fs"', 'it("mint", async () => {', `  const auth = await import(${JSON.stringify(slash(path.join(root, "lib", "internal-auth.ts")))})`, ...Object.entries(ids).map(([r, id]) => `  writeFileSync(${JSON.stringify(slash(path.join(SP, `cookie-adm-${r}.txt`)))}, await auth.newSession(Date.now(), ${JSON.stringify(id)}))`), "})", ""].join("\n"))
  execFileSync(process.execPath, ["--env-file=.env.local", "node_modules/vitest/vitest.mjs", "run", "--root", SP, "--dir", SP, path.join(SP, "mint-adm.test.ts")], { cwd: root, stdio: "ignore" })
  const as = (r) => ({ cookie: `gf_interno=${fs.readFileSync(path.join(SP, `cookie-adm-${r}.txt`), "utf8")}`, "content-type": "application/json", "x-interno-nombre": "Prueba" })
  const api = (h, p2, body) => fetch(BASE + p2, body ? { method: "POST", headers: h, body: JSON.stringify(body) } : { headers: h })
  const PASS = "S3creta-WD!"
  const added = await (await api(H, "/api/interno/administradas/secretos", { action: "add", sitio: SITE, slotId: D1, label: "Admin web", user: "admin", pass: PASS })).json()
  console.log("admin adds:", added.ok === true)
  const offList = await (await api(as("oficina"), `/api/interno/administradas/secretos?sitio=${SITE}`)).text()
  console.log("secrets api never returns sealed or plain fields to oficina:", !offList.includes(PASS) && !/sealed|"pass"|v1:/.test(offList) && offList.includes("Admin web"))
  console.log("oficina reveal:", (await api(as("oficina"), "/api/interno/administradas/secretos/ver", { sitio: SITE, id: added.slot.id })).status)
  console.log("oficina add:", (await api(as("oficina"), "/api/interno/administradas/secretos", { action: "add", sitio: SITE, slotId: D1, label: "X", pass: "x" })).status)
  const shown = await (await api(H, "/api/interno/administradas/secretos/ver", { sitio: SITE, id: added.slot.id })).json()
  console.log("admin reveal:", shown.pass === PASS, shown.user, "views:", (await db.query(`select count(*)::int n from managed_secret_views where site_id = $1`, [SITE])).rows[0].n)
  const repl = await (await api(H, "/api/interno/administradas/secretos", { action: "replace", sitio: SITE, id: added.slot.id, slotId: D1, label: "Admin web", user: "admin", pass: "Otra-WD-2", reason: "Rotación" })).json()
  const versions = (await db.query(`select count(*)::int n, count(retired_at)::int r from managed_secrets where site_id = $1`, [SITE])).rows[0]
  console.log("replaced:", repl.ok === true, "versions", versions.n, "retired", versions.r)
  console.log("delete refused:", await db.query(`delete from managed_secrets where site_id = $1`, [SITE]).then(() => "deleted", (e) => (/keeps every version/.test(e.message) ? "refused" : e.message)))
  const codes = {}
  for (const r of ["cobranza", "tecnico"]) {
    const sync = await api(as(r), "/api/interno/sync", { kind: "administradas", since: 0, changes: [] })
    codes[r] = [sync.status, (await api(as(r), `/api/interno/administradas/estado?sitio=${SITE}`)).status, (await api(as(r), `/api/interno/administradas/secretos?sitio=${SITE}`)).status, (await api(as(r), "/api/interno/administradas/vpn")).status]
  }
  console.log("other roles:", JSON.stringify(codes))
  const est = await (await api(as("oficina"), `/api/interno/administradas/estado?sitio=${SITE}`)).json()
  console.log("oficina estado:", est.ok === true, "canReveal", est.canReveal, "no secret", !JSON.stringify(est).includes("Otra-WD-2"))
  console.log("oficina vpn:", (await api(as("oficina"), "/api/interno/administradas/vpn")).status)

  // A removed device keeps its logins, reachable by admins (review 2026-12-05).
  await api(H, "/api/interno/administradas/secretos", { action: "add", sitio: SITE, slotId: D2, label: "SSH switch", user: "admin", pass: "Sw-WD-3" })
  const ver = (await db.query(`select version from managed_sites where id = $1`, [SITE])).rows[0].version
  const without = site()
  without.devices = without.devices.filter((d) => d.id !== D2)
  await fetch(BASE + "/api/interno/sync", { method: "POST", headers: H, body: JSON.stringify({ kind: "administradas", since: 0, changes: [{ id: SITE, baseVersion: ver, data: without, deleted: false, editedAt: new Date().toISOString() }] }) })
  await api(H, "/api/interno/administradas/secretos", { action: "retire", sitio: SITE, slotId: D2 })

  // The page, as the admin (390 and 1440) and as Oficina.
  const { chromium } = req("playwright")
  const browser = await chromium.launch()
  const errors = []
  const page = async (who, width) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, locale: "es-MX" })
    const c = who === "admin" ? cookie : fs.readFileSync(path.join(SP, `cookie-adm-${who}.txt`), "utf8")
    await ctx.addCookies([{ name: "gf_interno", value: c, domain: "localhost", path: "/" }])
    await ctx.addInitScript(() => { try { localStorage.setItem("gigafazt-nombre", "Prueba WD") } catch {} })
    const p = await ctx.newPage()
    p.on("pageerror", (e) => errors.push(`${who}${width}: ${e.message.slice(0, 160)}`))
    p.on("console", (m) => m.type() === "error" && !/insights|Failed to load/.test(m.text()) && errors.push(`${who}${width}: ${m.text().slice(0, 160)}`))
    await p.goto(`${BASE}/interno/admin/redes-administradas?r=${SITE}`)
    await p.getByRole("heading", { name: "Hotel Prueba WD" }).waitFor({ timeout: 30000 })
    await p.getByText(/^Reportando/).first().waitFor({ timeout: 15000 })
    return p
  }
  for (const width of [390, 1440]) {
    const p = await page("admin", width)
    const lobby = p.getByRole("article", { name: /AP · Lobby/ })
    const folded = !(await lobby.getByRole("button", { name: "Mostrar" }).first().isVisible())
    await lobby.locator("summary").first().click()
    await lobby.getByRole("button", { name: "Mostrar" }).first().click()
    await lobby.getByText("Otra-WD-2").waitFor({ timeout: 10000 })
    const vpnIp = await lobby.getByText("Por la VPN: 10.80.").count()
    const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    const who = (await db.query(`select member from managed_secret_views where site_id = $1 order by id desc limit 1`, [SITE])).rows[0]?.member
    const removed = await p.getByRole("heading", { name: "Accesos de lo que se quitó" }).count()
    console.log(`${width} who: ${who} removed block: ${removed}`)
    if (process.env.SHOT_DIR) await p.screenshot({ path: path.join(process.env.SHOT_DIR, `adm-${width}.png`), fullPage: true })
    console.log(`${width} admin: folded ${folded} shown true vpn ${vpnIp > 0} overflow ${over}`)
    await p.context().close()
  }
  // The list shows each site's state; the Routers page hides deployment and PPPoE controls on an edge router.
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, locale: "es-MX" })
    await ctx.addCookies([{ name: "gf_interno", value: cookie, domain: "localhost", path: "/" }])
    await ctx.addInitScript(() => { try { localStorage.setItem("gigafazt-nombre", "Prueba WD") } catch {} })
    const p = await ctx.newPage()
    p.on("pageerror", (e) => errors.push(`list: ${e.message.slice(0, 160)}`))
    await p.goto(`${BASE}/interno/admin/redes-administradas`)
    const row = p.getByRole("link", { name: /Hotel Prueba WD/ })
    await row.getByText("Todo en línea").waitFor({ timeout: 20000 }).catch(() => undefined)
    if (process.env.SHOT_DIR) await p.screenshot({ path: path.join(process.env.SHOT_DIR, "adm-list-390.png"), fullPage: true })
    console.log("list state:", await row.getByText("Todo en línea").count())
    await p.goto(`${BASE}/interno/software/wispdavor/routers`)
    const card = p.locator("div.rounded-2xl", { hasText: "Hotel Prueba WD (borde)" }).last()
    await card.waitFor({ timeout: 20000 }).catch(() => undefined)
    const edit = card.locator("summary", { hasText: EDIT })
    if (await edit.count()) await edit.click()
    console.log("edge router controls:", await card.getByLabel(PPPOE).count(), "named:", (await card.innerText()).includes("Red administrada (router de borde): Hotel Prueba WD"))
    await ctx.close()
  }
  const po = await page("oficina", 390)
  console.log("oficina page: mostrar", await po.getByRole("button", { name: "Mostrar" }).count(), "label", await po.getByText("Admin web").count() > 0)
  await po.context().close()
  await browser.close()
  console.log("errors:", JSON.stringify(errors))
  if (process.env.ADM_KEEP) return db.end()

  // Clean up
  const q = async (sql, a) => (await db.query(sql, a)).rowCount
  console.log("cleanup:", JSON.stringify({
    actions: await q(`delete from router_actions where router_id = any($1)`, [[rid, other.router.id]]),
    tunnels: await q(`delete from router_tunnels where router_id = any($1)`, [[rid, other.router.id]]),
    routers: await q(`delete from routers where id = any($1)`, [[rid, other.router.id]]),
    states: await q(`delete from managed_device_state where site_id = $1`, [SITE]),
    pings: await q(`delete from managed_pings_5m where site_id = $1`, [SITE]),
    seen: await q(`delete from managed_seen where site_id = $1`, [SITE]),
    views: await q(`delete from managed_secret_views where site_id = $1`, [SITE]),
    secrets: await (async () => { const c = await db.connect(); try { await c.query("begin"); await c.query("alter table managed_secrets disable trigger managed_secrets_no_change"); const r = await c.query(`delete from managed_secrets where site_id = $1`, [SITE]); await c.query("alter table managed_secrets enable trigger managed_secrets_no_change"); await c.query("commit"); return r.rowCount } finally { c.release() } })(),
    accounts: await q(`delete from team_members where name like 'Prueba Adm %'`),
    versions: await q(`delete from managed_site_versions where managed_site_id = $1`, [SITE]),
    site: await q(`delete from managed_sites where id = $1`, [SITE]),
  }))
  await db.end()
})().catch((e) => { console.error(e); process.exit(1) })
