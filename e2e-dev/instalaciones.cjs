// Instalaciones (owner 2026-11-28) on dev: a deployment with a Red óptica (port → 1:8 base → 1:8 box on floor 3, output
// 2 = apartment 302) and a new-apartment job. The readings API (photo required, a resend kept once, a correction needs
// a reason, append-only even in SQL, a reading's photo can't be removed), video storage off without R2, then the page
// on a phone (measure the drop end, Terminar) and the deployment's Red óptica block. Cleans up.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const { chromium, devices } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const SP = process.env.SP, BASE = "http://localhost:3000"
const cookie = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const H = { cookie: `gf_interno=${cookie}`, "content-type": "application/json", "x-interno-nombre": "Prueba%20WD" }
const SITE = "wdtest-inst-site", JOB = "wdtest-inst-job", PORT = "wdtest-inst-port", BASE_N = "wdtest-inst-n1", BOX = "wdtest-inst-n2", TOWER = "wdtest-inst-tA"
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")
const change = (data) => ({ id: data.id, baseVersion: null, data, deleted: false, editedAt: new Date().toISOString() })
const j = async (r) => { const t = await r.text(); try { return JSON.parse(t) } catch { return t } }
const reading = (fields, photo = true) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, String(v))
  if (photo) f.set("foto", new Blob([PNG], { type: "image/png" }), "medidor.png")
  return fetch(BASE + "/api/interno/instalaciones/lectura", { method: "POST", headers: { cookie: H.cookie, "x-interno-nombre": H["x-interno-nombre"] }, body: f })
}

;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  for (let i = 0; i < 40; i++) { try { await fetch(BASE + "/es"); break } catch { await new Promise((r) => setTimeout(r, 1000)) } }
  const now = new Date().toISOString()
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" })
  const node = (p) => ({ ratio: 8, tap: null, label: "", place: { roomId: "", towerId: "", floor: null }, meters: null, apartments: {}, materialId: "", origin: "diseño", addedBy: "", addedAt: "", reviewed: true, retired: false, notes: "", ...p })
  const site = {
    id: SITE, name: "Torre Instalación Prueba", address: "Av. Prueba 9", municipality: "Cuernavaca", createdAt: now, updatedAt: now,
    towers: [{ id: TOWER, name: "A", floors: 6, apartments: 24, perFloor: [] }],
    rooms: [{ id: "wdtest-inst-room", name: "Cuarto", ports: [{ id: PORT, port: "0/1/0", towerId: TOWER, splitters: "1:8 base" }] }],
    optical: [
      node({ id: BASE_N, kind: "plc", label: "Base", place: { roomId: "wdtest-inst-room", towerId: "", floor: null }, parent: { portId: PORT, nodeId: "", output: 1 } }),
      node({ id: BOX, kind: "caja", label: "Caja piso 3", place: { roomId: "", towerId: TOWER, floor: 3 }, parent: { portId: "", nodeId: BASE_N, output: 3 }, apartments: { 2: "302" } }),
    ],
  }
  const job = { id: JOB, type: "departamento", siteId: SITE, towerId: TOWER, apartment: "302", installers: ["Prueba WD"], date: today, status: "abierta", nodeIds: [], updatedAt: now }
  try {
    await fetch(BASE + "/api/interno/sync", { method: "POST", headers: H, body: JSON.stringify({ kind: "sites", since: 0, changes: [change(site)] }) })
    await fetch(BASE + "/api/interno/sync", { method: "POST", headers: H, body: JSON.stringify({ kind: "instalaciones", since: 0, changes: [change(job)] }) })
    const base = { instalacion: JOB, sitio: SITE, elemento: BOX, salida: 2, onda: 1490, medido: now }
    const r1 = await reading({ ...base, id: "wdtest-inst-r1", en: "salida", dbm: -20.1 })
    const b1 = await j(r1)
    console.log("first:", r1.status, b1.reading?.status, b1.reading?.expected)
    const again = await j(await reading({ ...base, id: "wdtest-inst-r1", en: "salida", dbm: -5 }))
    console.log("resend:", again.duplicate, again.reading?.dbm, "rows:", (await db.query(`select count(*)::int as n from install_readings where id = 'wdtest-inst-r1'`)).rows[0].n)
    console.log("no photo:", (await j(await reading({ ...base, id: "wdtest-inst-r2", en: "salida", dbm: -20 }, false))).error)
    console.log("correction w/o reason:", (await j(await reading({ ...base, id: "wdtest-inst-r3", en: "salida", dbm: -25, reemplaza: "wdtest-inst-r1" }))).error)
    const fix = await j(await reading({ ...base, id: "wdtest-inst-r4", en: "salida", dbm: -25, reemplaza: "wdtest-inst-r1", motivo: "conector sucio" }))
    console.log("correction:", fix.reading?.status, fix.reading?.replacesId)
    console.log("wrong point:", (await j(await reading({ ...base, id: "wdtest-inst-r6", en: "extremo", dbm: -21, reemplaza: "wdtest-inst-r1", motivo: "x" }))).error, "photos:", (await db.query(`select count(*)::int as n from field_files where ref_id = 'wdtest-inst-r6'`)).rows[0].n)
    console.log("omitted w/o reason:", (await j(await reading({ ...base, id: "wdtest-inst-r5", en: "salida", omitido: 1 }, false))).error)
    const del = await fetch(BASE + `/api/interno/campo/${b1.reading.photoId}`, { method: "DELETE", headers: H })
    console.log("photo delete:", del.status)
    const sql = await db.query(`update install_readings set dbm = -1 where id = 'wdtest-inst-r1'`).then(() => "changed", (e) => (/append-only/.test(e.message) ? "refused" : e.message))
    console.log("sql update:", sql)
    const counts = await j(await fetch(BASE + `/api/interno/instalaciones/lecturas?sitio=${SITE}&resumen=1`, { headers: H }))
    console.log("counts:", JSON.stringify(counts.counts))
    const list = await fetch(BASE + `/api/interno/instalaciones/video?dia=${today}`, { headers: H })
    const v = await fetch(BASE + "/api/interno/instalaciones/video", { method: "POST", headers: H, body: JSON.stringify({ accion: "crear", nombre: "x.mp4", tipo: "video/mp4", tamano: 1, dia: today, instalaciones: [] }) })
    console.log("video list:", list.status, JSON.stringify(await j(list)))
    console.log("video:", v.status, (await j(v)).error ?? "on")

    const browser = await chromium.launch()
    for (const [name, dev] of [["390", devices["Pixel 7"]], ["1440", { viewport: { width: 1440, height: 1000 } }]]) {
      const ctx = await browser.newContext({ ...dev, locale: "es-MX" })
      await ctx.addCookies([{ name: "gf_interno", value: cookie, domain: "localhost", path: "/" }])
      await ctx.addInitScript(() => { try { localStorage.setItem("gigafazt-sync", JSON.stringify({ name: "Prueba WD" })) } catch {} })
      const page = await ctx.newPage()
      const errors = []
      page.on("pageerror", (e) => errors.push(e.message))
      page.on("console", (m) => m.type() === "error" && !/insights|Failed to load|geolocation|503/i.test(m.text()) && errors.push(m.text()))
      await page.goto(`${BASE}/interno/instalaciones?i=${JOB}`)
      await page.getByText(/puntos? que medir/).waitFor({ timeout: 20000 })
      const pts = await page.locator("ol > li").count()
      if (name === "390") {
        await page.getByRole("button", { name: "Medir" }).first().click()
        await page.getByLabel("Lectura del medidor").fill("-21.2")
        await page.locator('input[type="file"][capture]').setInputFiles({ name: "medidor.png", mimeType: "image/png", buffer: PNG })
        await page.getByRole("button", { name: "Guardar lectura" }).click()
        await page.getByText("-21.2 dBm").waitFor({ timeout: 20000 }).catch(async (e) => {
          await page.screenshot({ path: path.join(process.env.SHOTS || SP, "instalaciones-fail.png"), fullPage: true })
          console.log("alerts:", JSON.stringify(await page.getByRole("alert").allInnerTexts()), "status:", JSON.stringify(await page.getByRole("status").allInnerTexts()), "errors:", JSON.stringify(errors))
          throw e
        })
        const finish = page.getByRole("button", { name: "Terminar instalación" })
        console.log(`${name} measured: points ${pts} finish enabled: ${await finish.isEnabled()}`)
        await finish.click()
        await page.getByText(/Terminada por/).waitFor({ timeout: 10000 })
        await page.getByRole("button", { name: "Sincronizar ahora" }).click().catch(() => {})
        await page.waitForTimeout(4000)
      }
      await page.screenshot({ path: path.join(process.env.SHOTS || SP, `instalaciones-${name}.png`), fullPage: true })
      const over1 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      await page.goto(`${BASE}/interno/instalaciones`)
      await page.getByText("Video del día").waitFor({ timeout: 20000 })
      await page.getByText(/Almacenamiento de video sin configurar/).waitFor({ timeout: 15000 }).catch(() => {})
      const off = await page.getByText(/Almacenamiento de video sin configurar/).count()
      await page.screenshot({ path: path.join(process.env.SHOTS || SP, `instalaciones-list-${name}.png`), fullPage: true })
      const over2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      await page.goto(`${BASE}/interno/admin/despliegues?d=${SITE}#red`)
      await page.getByRole("heading", { name: "Red óptica" }).waitFor({ timeout: 20000 })
      await page.getByRole("button", { name: "Retirar" }).first().waitFor({ timeout: 15000 }).catch(() => {})
      const retire = await page.getByRole("button", { name: "Retirar" }).count()
      await page.locator("#red").screenshot({ path: path.join(process.env.SHOTS || SP, `despliegues-red-${name}.png`) })
      const over3 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      console.log(`${name}: points ${pts} video off ${off} retire ${retire} overflow ${over1} ${over2} ${over3}`)
      console.log(`${name} errors: ${JSON.stringify(errors)}`)
      await ctx.close()
    }
    await browser.close()
    await new Promise((r) => setTimeout(r, 3000))
    const row = (await db.query(`select status from installations where id = $1`, [JOB])).rows[0]
    console.log("job on server:", row?.status)
  } finally {
    const c = await db.connect()
    try {
      await c.query(`delete from field_files where ref_kind = 'lectura' and ref_id in (select id from install_readings where installation_id = $1)`, [JOB])
      await c.query("begin")
      await c.query(`alter table install_readings disable trigger install_readings_no_change`)
      const n = (await c.query(`delete from install_readings where installation_id = $1`, [JOB])).rowCount
      await c.query(`alter table install_readings enable trigger install_readings_no_change`)
      await c.query("commit")
      await db.query(`delete from installation_versions where installation_id = $1`, [JOB])
      await db.query(`delete from installations where id = $1`, [JOB])
      await db.query(`delete from site_versions where site_id = $1`, [SITE])
      await db.query(`delete from sites where id = $1`, [SITE])
      console.log("cleanup:", n)
    } catch (e) {
      await c.query("rollback").catch(() => {})
      console.log("cleanup failed:", e.message)
    } finally {
      c.release()
    }
    await db.end()
  }
})().catch((e) => { console.error(e); process.exit(1) })
