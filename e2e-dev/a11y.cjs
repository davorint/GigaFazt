// Accessibility (review 2026-12-01; hard rule: WCAG 2.2 AA): axe-core's WCAG 2.0/2.1/2.2 A and AA rules on every
// /interno page at 390 and 1440, with the disclosures open. Prints each rule broken, how many elements and a sample.
// Not in the default run (slow): `ONLY=a11y.cjs npm run e2e:dev`; SEED=file.json fills the browser with records,
// PAGES, WIDTHS and SHARD=k/n as in crawl.cjs.
const { createRequire } = require("node:module")
const req = createRequire("D:/CENTRALDEFIBRAS/centraldefibras/package.json")
const { chromium } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const SP = process.env.SP
const root = "D:/CENTRALDEFIBRAS/centraldefibras"
const AXE = fs.readFileSync(req.resolve("axe-core/axe.min.js"), "utf8")
const seed = process.env.SEED ? JSON.parse(fs.readFileSync(process.env.SEED, "utf8")) : {}
const pages = () => {
  const dir = path.join(root, "app", "[locale]", "interno")
  const out = []
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { if (f.isDirectory()) walk(path.join(d, f.name)); else if (f.name === "page.tsx") out.push("/interno" + path.relative(dir, d).split(path.sep).map((s) => "/" + s).join("")) } }
  walk(dir)
  return out.map((p) => p.replace("/[tool]", "/autorizar-onu").replace(/\/$/, "")).sort()
}
;(async () => {
  const b = await chromium.launch()
  const [k, n] = (process.env.SHARD || "0/1").split("/").map(Number)
  const list = (process.env.PAGES ? process.env.PAGES.split(",") : pages()).filter((_, i) => i % n === k)
  const totals = {}
  for (const width of (process.env.WIDTHS || "390,1440").split(",").map(Number)) {
    const c = await b.newContext({ viewport: { width, height: 900 }, locale: "es-MX", timezoneId: "America/Mexico_City" })
    await c.addCookies([{ name: "gf_interno", value: fs.readFileSync(SP + "/cookie.txt", "utf8"), domain: "localhost", path: "/" }])
    await c.addInitScript((seed) => { try { localStorage.setItem("gigafazt-sync", JSON.stringify({ name: "Prueba WD" })); for (const [k, l] of Object.entries(seed)) localStorage.setItem(k, JSON.stringify({ v: 1, list: l })) } catch {} }, seed)
    await c.route("**/api/**", (r) => (r.request().method() === "GET" ? r.continue() : r.request().url().endsWith("/api/interno/sync") ? r.continue({ postData: JSON.stringify({ ...JSON.parse(r.request().postData() || "{}"), changes: [] }) }) : r.abort()))
    for (const p of list) {
      const page = await c.newPage()
      await page.goto("http://localhost:3000" + p, { waitUntil: "load" }).catch(() => {})
      await page.waitForTimeout(2500)
      // Open every disclosure so their contents are audited too.
      await page.evaluate(() => document.querySelectorAll("main details").forEach((d) => (d.open = true))).catch(() => {})
      await page.waitForTimeout(500)
      await page.addScriptTag({ content: AXE })
      const r = await page.evaluate(async () => {
        const res = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }, resultTypes: ["violations"] })
        return res.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, target: v.nodes[0]?.target?.join(" ").slice(0, 90), html: v.nodes[0]?.html?.slice(0, 120), why: v.nodes[0]?.failureSummary?.split("\n").slice(1, 2).join(" ").slice(0, 160) }))
      }).catch((e) => [{ id: "axe-error", n: 1, why: e.message.slice(0, 100) }])
      if (r.length) console.log(`✗ ${width} ${p}\n` + r.map((v) => `    ${v.id} (${v.impact}) ×${v.n}: ${v.target}\n      ${v.html}\n      ${v.why}`).join("\n"))
      else console.log(`✓ ${width} ${p}`)
      for (const v of r) totals[v.id] = (totals[v.id] || 0) + v.n
      await page.close()
    }
    await c.close()
  }
  console.log("totals:", JSON.stringify(totals))
  await b.close()
})()
