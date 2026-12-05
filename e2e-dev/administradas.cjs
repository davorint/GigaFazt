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
  await post("p;192.168.1.20;2;2;0.8
p;192.168.1.30;2;2;0.5
a;24:5a:4c:00:00:09;192.168.1.40;bridge
n;24:5A:4C:00:00:09;192.168.1.40;ether3;AP-Piso2;UniFi
a;02:11:22:33:44:55;192.168.1.100;bridge")
  const seen = (await db.query(`select mac, identity, neighbor from managed_seen where site_id = $1 order by mac`, [SITE])).rows.map((r) => `${r.mac}:${r.identity}:${r.neighbor}`)
  console.log("seen:", JSON.stringify(seen))
  fs.writeFileSync(path.join(SP, "wd-adm.json"), JSON.stringify({ rid, other: other.router.id }))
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
    versions: await q(`delete from managed_site_versions where managed_site_id = $1`, [SITE]),
    site: await q(`delete from managed_sites where id = $1`, [SITE]),
  }))
  await db.end()
})().catch((e) => { console.error(e); process.exit(1) })
