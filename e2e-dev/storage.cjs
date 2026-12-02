// Phone storage moved to IndexedDB (design 2026-12-02): a phone with the old localStorage format and an unsent edit
// opens the new version → the edit reaches the database and the old keys are gone (preferences stay); a second tab
// sees the first tab's new note. Throwaway notes (wdtest-st-*), removed at the end.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const { chromium } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const SP = process.env.SP, B = "http://localhost:3000"
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const wait = async (fn, ms = 20000) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v || Date.now() > end) return v
    await new Promise((r) => setTimeout(r, 500))
  }
}
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  const b = await chromium.launch()
  const errors = []
  try {
    const at = new Date().toISOString()
    const note = { id: "wdtest-st-note", title: "Prueba almacenamiento", body: "", color: "amarillo", pinned: false, doneAt: "", linkKind: "", linkId: "", by: "Prueba WD", createdAt: at, updatedAt: at }
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX" })
    await ctx.addCookies([{ name: "gf_interno", value: admin, domain: "localhost", path: "/" }])
    // The phone as it is today, once (later pages see what the app left).
    await ctx.addInitScript(({ note, at }) => {
      if (localStorage.getItem("wdtest-seeded")) return
      localStorage.setItem("wdtest-seeded", "1")
      localStorage.setItem("gigafazt-notas", JSON.stringify({ v: 1, list: [note] }))
      localStorage.setItem("gigafazt-sync", JSON.stringify({ name: "Prueba WD", adopted: true, rev: {}, meta: { notes: { [note.id]: { v: null, dirty: 1, at } } } }))
      localStorage.setItem("gigafazt-asternos", JSON.stringify({ wdtest: true }))
    }, { note, at })
    const p = await ctx.newPage()
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 160)))
    await p.goto(B + "/interno/admin/notas")
    const sent = await wait(async () => (await db.query(`select count(*)::int n from notes where id = 'wdtest-st-note'`)).rows[0].n)
    const left = await p.evaluate(() => ["gigafazt-notas", "gigafazt-sync"].filter((k) => localStorage.getItem(k) !== null).length)
    const prefs = await p.evaluate(() => [localStorage.getItem("gigafazt-asternos") !== null, localStorage.getItem("gigafazt-nombre")])
    console.log("moved: sent", sent, "old keys", left, "prefs kept", prefs[0], "name", prefs[1])
    console.log("shown:", await p.getByText("Prueba almacenamiento").count())
    // A second tab adds a note; the first one shows it without reloading.
    const q = await ctx.newPage()
    q.on("pageerror", (e) => errors.push(e.message.slice(0, 160)))
    await q.goto(B + "/interno/admin/notas")
    await q.getByPlaceholder("Escribe la nota…").fill("wdtest-st segunda pestaña")
    await q.getByRole("button", { name: "Pegar nota" }).click()
    const seen = await wait(async () => (await p.getByText("wdtest-st segunda pestaña").count()) > 0, 10000)
    console.log("tabs: seen", seen ? 1 : 0)
    // And it survives a reload (it's stored, not only in memory).
    await p.reload()
    console.log("reload: shown", await wait(async () => p.getByText("wdtest-st segunda pestaña").count(), 15000))
    console.log("errors:", JSON.stringify(errors))
  } finally {
    await b.close()
    await db.query(`delete from note_versions where note_id in (select id from notes where id = 'wdtest-st-note' or data->>'body' like 'wdtest-st%')`).catch(() => {})
    console.log("cleanup:", (await db.query(`delete from notes where id = 'wdtest-st-note' or data->>'body' like 'wdtest-st%'`)).rowCount)
    await db.end()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
