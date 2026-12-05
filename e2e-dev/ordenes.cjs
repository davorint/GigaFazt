// Órdenes de compra (owner 2026-12-05): an order of 2 ONTs and a tool is made on the page, marked ordered and received
// with the serials: the stock movement, the two units, the tool in Herramientas, the option bought and the bill in
// Cuentas por pagar are all recorded. Throwaway records (wdtest-ord-*, "Ordenes Prueba"), removed at the end.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const { chromium } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const SP = process.env.SP, B = "http://localhost:3000"
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const PROV = "wdtest-ord-prov", ONT = "wdtest-ord-ont", BUY = "wdtest-ord-buy"
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  let orderId = ""
  try {
    const H = { cookie: `gf_interno=${admin}`, "content-type": "application/json", "x-interno-nombre": "Prueba%20WD" }
    const now = new Date().toISOString()
    const sync = (kind, data) => fetch(B + "/api/interno/sync", { method: "POST", headers: H, body: JSON.stringify({ kind, since: 0, changes: [{ id: data.id, baseVersion: null, deleted: false, editedAt: now, data }] }) })
    await sync("providers", { id: PROV, kinds: ["material"], tradeName: "Proveedor Ordenes Prueba", legalName: "Proveedor Ordenes Prueba SA", terms: { creditDays: 10 }, updatedAt: now })
    await sync("materials", { id: ONT, name: "ONT Ordenes Prueba", category: "equipo", unit: "pza", serialized: true, updatedAt: now })
    await sync("toolbuys", { id: BUY, need: "Fusionadora Ordenes", category: "empalme", brand: "Signal Fire", model: "AI-9", status: "aprobado", quantity: 1, offers: [], updatedAt: now })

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
    await p.goto(B + "/interno/admin/ordenes")
    await p.getByRole("button", { name: "Nueva orden" }).click()
    const form = p.getByRole("group", { name: "Nueva orden" })
    await form.getByLabel("Proveedor").selectOption({ label: "Proveedor Ordenes Prueba" })
    await form.getByRole("button", { name: "Agregar material" }).click()
    const l1 = form.getByRole("group", { name: "Qué se pide 1" })
    await l1.getByLabel("Material").selectOption({ label: "ONT Ordenes Prueba (pza)" })
    await l1.getByRole("textbox", { name: "Cantidad", exact: true }).fill("2")
    await l1.getByRole("textbox", { name: "Precio por pieza (con IVA)", exact: true }).fill("900")
    await form.getByRole("button", { name: "Agregar herramienta" }).click()
    const l2 = form.getByRole("group", { name: "Qué se pide 2" })
    await l2.getByLabel("Herramienta (de Compras de herramientas)").selectOption({ label: "Fusionadora Ordenes · Signal Fire AI-9" })
    await l2.getByRole("textbox", { name: "Precio por pieza (con IVA)", exact: true }).fill("12000")
    if (process.env.SHOT) await form.screenshot({ path: process.env.SHOT })
    await form.getByRole("button", { name: "Guardar" }).click()
    const card = p.locator("article", { hasText: "Proveedor Ordenes Prueba" })
    await card.waitFor({ timeout: 15000 })
    console.log("made:", (await card.innerText()).replace(/\s+/g, " ").includes("$13,800.00"))
    await card.getByRole("button", { name: "Marcar pedida" }).click()
    await card.getByRole("button", { name: "Recibir" }).click()
    await card.getByLabel(/Números de serie de ONT Ordenes Prueba/).fill("wdtestsn1\nWDTESTSN1")
    await card.getByRole("button", { name: "Registrar la recepción" }).click()
    console.log("repeated serials refused:", await card.getByText(/número de serie distinto/).count())
    await card.getByLabel(/Números de serie de ONT Ordenes Prueba/).fill("wdtestsn1\nWDTESTSN2")
    await card.getByRole("button", { name: "Registrar la recepción" }).click()
    let row
    for (let i = 0; i < 30; i++) {
      row = (await db.query(`select id, stage, data->>'payableId' as payable from purchase_orders where supplier_id = $1 and deleted_at is null`, [PROV])).rows[0]
      if (row?.stage === "recibida") break
      await p.waitForTimeout(1000)
    }
    orderId = row?.id ?? ""
    await p.waitForTimeout(3000)
    const moves = (await db.query(`select (data->>'qty')::float as qty, data->>'to' as place from stock_moves where data->>'batch' = $1 and deleted_at is null`, [orderId])).rows
    const units = (await db.query(`select data->>'serial' as serial from units where data->>'serial' like 'WDTESTSN%' and deleted_at is null order by 1`)).rows.map((r) => r.serial)
    const tool = (await db.query(`select (data->>'quantity')::int as q, (data->>'price')::float as price from tools where data->>'name' = 'Fusionadora Ordenes' and deleted_at is null`)).rows[0]
    const buy = (await db.query(`select data->>'status' as status from tool_buys where id = $1`, [BUY])).rows[0]
    const bill = (await db.query(`select (data->>'amount')::float as amount, data->>'providerId' as prov, data->>'category' as cat from payables where id = $1`, [row?.payable ?? ""])).rows[0]
    console.log("received:", row?.stage, "moves", JSON.stringify(moves), "units", units.join(","), "tool", tool && `${tool.q} ${tool.price}`, "option", buy?.status, "bill", bill && `${bill.amount} ${bill.prov === PROV} ${bill.cat}`)
    // Received orders leave "Por recibir".
    await p.getByLabel("Mostrar").selectOption("recibidas")
    await card.waitFor({ timeout: 10000 })
    console.log("card:", (await card.innerText()).toLowerCase().includes("recibida") && (await card.getByRole("link", { name: "Ver la cuenta por pagar" }).count()) === 1, "overflow", await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "errors", JSON.stringify(errors))
    await b.close()
  } finally {
    const del = async (table, versions, fk, where, args) => {
      if (versions) await db.query(`delete from ${versions} where ${fk} in (select id from ${table} where ${where})`, args).catch(() => {})
      return (await db.query(`delete from ${table} where ${where}`, args).catch(() => ({ rowCount: 0 }))).rowCount
    }
    await del("payables", "payable_versions", "payable_id", `data->>'providerId' = $1`, [PROV])
    await del("stock_moves", "stock_move_versions", "move_id", `data->>'batch' = $1`, [orderId || "-"])
    await del("units", "unit_versions", "unit_id", `data->>'serial' like 'WDTESTSN%'`, [])
    await del("tools", "tool_versions", "tool_id", `data->>'name' = 'Fusionadora Ordenes'`, [])
    await del("tool_buys", "tool_buy_versions", "tool_buy_id", `id = $1`, [BUY])
    await del("purchase_orders", "purchase_order_versions", "purchase_order_id", `supplier_id = $1`, [PROV])
    await del("materials", "material_versions", "material_id", `id = $1`, [ONT])
    console.log("cleanup:", await del("providers", "provider_versions", "provider_id", `id = $1`, [PROV]))
    await db.end()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
