// Equipos de Telecom → WireGuard end to end on dev: a router's agent sends hardware + interface lines (first report =
// counters only, second = growth), history is seeded for 24 h and 30 days, and the page shows it at 390 and 1440 px
// with no overflow or errors. Screenshots in .screenshots/wireguard-*.png. Cleans up after itself.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const { chromium, devices } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const SP = process.env.SP, BASE = "http://localhost:3000"
const SHOTS = path.join(__dirname, "..", ".screenshots")
const cookie = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const H = { cookie: `gf_interno=${cookie}`, "content-type": "application/json", "x-interno-nombre": "Prueba" }

;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  for (let i = 0; i < 40; i++) { try { await fetch(BASE + "/es"); break } catch { await new Promise((r) => setTimeout(r, 1000)) } }
  const c = await (await fetch(BASE + "/api/interno/routers", { method: "POST", headers: H, body: JSON.stringify({ action: "create", name: "Prueba WireGuard", siteId: "", pppoe: true }) })).json()
  const rid = c.router.id
  const auth = "Bearer " + c.script.match(/Bearer ([^"]+)"/)[1]
  const post = (body) => fetch(BASE + "/api/routers/agente", { method: "POST", headers: { authorization: auth, "content-type": "text/plain" }, body }).then((r) => r.status)
  const lines = (rx, tx) => [`r;14;600000000;1073741824;80000000;134217728;1w2d03:04:05;48;24.1`, `i;ether1;${rx};${tx};true`, `i;wg-gigafazt;1000;2000;true`, "w;1m30s"].join("\n")
  console.log("first:", await post(lines(1000000, 500000)))
  const first = (await db.query(`select count(*)::int as n from router_if_5m where router_id = $1`, [rid])).rows[0].n
  console.log("first sighting counted:", first)
  // The next report 5 minutes later: 300 MB down, 30 MB up on ether1.
  await db.query(`update router_ifaces set seen_at = now() - interval '5 minutes' where router_id = $1`, [rid])
  console.log("second:", await post(lines(1000000 + 300e6, 500000 + 30e6)))
  const g = (await db.query(`select name, sum(rx)::bigint as rx, sum(tx)::bigint as tx from router_if_5m where router_id = $1 group by 1 order by 1`, [rid])).rows
  console.log("growth:", JSON.stringify(g))
  const hw = (await db.query(`select cpu, uptime, temp, volt from router_hw where router_id = $1`, [rid])).rows[0]
  console.log("hw:", JSON.stringify(hw))
  // History: every 5 minutes for 24 h, and hourly for 30 days.
  await db.query(
    `insert into router_hw (router_id, bucket, cpu, mem_used, mem_total, hdd_used, hdd_total, uptime, temp, volt)
       select $1, b, (20 + 15 * sin(extract(epoch from b) / 7200))::int, 500000000, 1073741824, 54217728, 134217728, 1000, 45 + 3 * sin(extract(epoch from b) / 9000), 24
         from generate_series(date_trunc('hour', now()) - interval '24 hours', now() - interval '10 minutes', interval '5 minutes') b on conflict do nothing`,
    [rid]
  )
  await db.query(
    `insert into router_if_5m (router_id, name, bucket, rx, tx)
       select $1, 'ether1', b, (200e6 + 150e6 * sin(extract(epoch from b) / 10000))::bigint, (20e6 + 10e6 * sin(extract(epoch from b) / 10000))::bigint
         from generate_series(date_trunc('hour', now()) - interval '24 hours', now() - interval '10 minutes', interval '5 minutes') b on conflict do nothing`,
    [rid]
  )
  await db.query(
    `insert into router_hw_hourly (router_id, hour, cpu_avg, cpu_max, mem_used, mem_total, hdd_used, hdd_total, temp_max, volt_min)
       select $1, h, 22 + 8 * sin(extract(epoch from h) / 86400), 60, 500000000, 1073741824, 54217728, 134217728, 50, 24
         from generate_series(date_trunc('hour', now()) - interval '30 days', date_trunc('hour', now()) - interval '25 hours', interval '1 hour') h on conflict do nothing`,
    [rid]
  )
  await db.query(
    `insert into router_if_hourly (router_id, name, hour, rx, tx, rx_peak, tx_peak)
       select $1, 'ether1', h, 2400e6, 240e6, 400e6, 40e6 from generate_series(date_trunc('hour', now()) - interval '30 days', date_trunc('hour', now()) - interval '25 hours', interval '1 hour') h on conflict do nothing`,
    [rid]
  )
  const api = async (rango) => (await fetch(`${BASE}/api/interno/wireguard?router=${rid}&rango=${rango}`, { headers: H })).json()
  const a24 = await api("24h")
  console.log("api 24h:", JSON.stringify({ router: a24.router?.id === rid, latest: a24.latest?.cpu, hw: a24.hw.length > 200, ifaces: a24.ifaces.map((i) => i.name), tunnel: a24.tunnel }))
  const a30 = await api("30d")
  console.log("api 30d:", JSON.stringify({ hw: a30.hw.length > 600, iface: (a30.ifaces.find((i) => i.name === "ether1")?.series.length ?? 0) > 600 }))
  console.log("bad range:", (await fetch(`${BASE}/api/interno/wireguard?rango=1y`, { headers: H })).status, "signed out:", (await fetch(`${BASE}/api/interno/wireguard`)).status)

  fs.mkdirSync(SHOTS, { recursive: true })
  const browser = await chromium.launch()
  const errors = []
  for (const [w, dev] of [[390, devices["Pixel 7"]], [1440, { viewport: { width: 1440, height: 900 } }]]) {
    const ctx = await browser.newContext({ ...dev, locale: "es-MX" })
    await ctx.addCookies([{ name: "gf_interno", value: cookie, domain: "localhost", path: "/" }])
    await ctx.addInitScript((id) => { try { localStorage.setItem("gigafazt-sync", JSON.stringify({ name: "Prueba WD" })); localStorage.setItem("wireguard.router", id) } catch {} }, rid)
    const p = await ctx.newPage()
    p.on("pageerror", (e) => errors.push(e.message))
    p.on("console", (m) => m.type() === "error" && !/insights|Failed to load/.test(m.text()) && errors.push(m.text()))
    await p.goto(BASE + "/interno/equipos-telecom/wireguard")
    await p.getByRole("heading", { name: "Hardware" }).waitFor({ timeout: 15000 })
    await p.getByText("Uso de CPU").first().waitFor({ timeout: 15000 })
    const charts = await p.locator("section svg").count()
    const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    await p.screenshot({ path: path.join(SHOTS, `wireguard-${w}.png`), fullPage: true })
    await p.getByRole("button", { name: "30 días" }).click()
    await p.waitForTimeout(1500)
    await p.locator("summary", { hasText: "Ver tabla" }).first().click()
    await p.locator("details[open] tbody tr").first().waitFor({ timeout: 10000 })
    const rows = await p.locator("details[open] tbody tr").count()
    await p.screenshot({ path: path.join(SHOTS, `wireguard-${w}-30d.png`), fullPage: true })
    console.log(`${w}: charts ${charts} table rows ${rows > 600} overflow ${over}`)
    await ctx.close()
  }
  await browser.close()
  console.log("errors:", JSON.stringify(errors))
  const q = async (sql) => (await db.query(sql, [rid])).rowCount
  let left = 0
  for (const t of ["router_hw", "router_hw_hourly", "router_ifaces", "router_if_5m", "router_if_hourly", "router_metrics", "router_users", "router_actions", "router_tunnels", "router_rest"]) await q(`delete from ${t} where router_id = $1`)
  left = await q(`delete from routers where id = $1`)
  console.log("cleanup:", left)
  await db.end()
})().catch((e) => { console.error(e); process.exit(1) })
