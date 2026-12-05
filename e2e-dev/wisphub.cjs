// WispDavor hub (owner 2026-12-05): modules in three groups by task; Cobranza sees only what it can open.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
const { Pool } = req("pg")
const { chromium } = req("playwright")
const fs = require("node:fs"), path = require("node:path")
const { execFileSync } = require("node:child_process")
const SP = process.env.SP, B = "http://localhost:3000"
const root = path.join(__dirname, "..")
const admin = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
;(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL })
  const cobId = (await db.query(`insert into team_members (name, pass_hash, admin, role) values ('Prueba Hub cobranza', 'x', false, 'cobranza') returning id`)).rows[0].id
  try {
    const slash = (p) => p.split(path.sep).join("/")
    fs.writeFileSync(
      path.join(SP, "mint-hub.test.ts"),
      ['import { it } from "vitest"', 'import { writeFileSync } from "node:fs"', 'it("mint", async () => {', `  const auth = await import(${JSON.stringify(slash(path.join(root, "lib", "internal-auth.ts")))})`, `  writeFileSync(${JSON.stringify(slash(path.join(SP, "cookie-hub-cob.txt")))}, await auth.newSession(Date.now(), ${JSON.stringify(cobId)}))`, "})", ""].join("\n")
    )
    execFileSync(process.execPath, ["--env-file=.env.local", "node_modules/vitest/vitest.mjs", "run", "--root", SP, "--dir", SP, path.join(SP, "mint-hub.test.ts")], { cwd: root, stdio: "ignore" })
    const cob = fs.readFileSync(path.join(SP, "cookie-hub-cob.txt"), "utf8")
    const b = await chromium.launch()
    const look = async (cookie) => {
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX" })
      await ctx.addCookies([{ name: "gf_interno", value: cookie, domain: "localhost", path: "/" }])
      await ctx.addInitScript(() => {
        try {
          localStorage.setItem("gigafazt-nombre", "Prueba WD")
        } catch {}
      })
      const p = await ctx.newPage()
      await p.goto(B + "/interno/software/wispdavor")
      await p.getByRole("heading", { name: "Módulos" }).waitFor({ timeout: 30000 })
      await p.waitForTimeout(2500)
      const groups = await p.locator("h3[id^='wd-g-']").allInnerTexts()
      const red = await p.locator("ul[aria-labelledby='wd-g-red'] a").count()
      const despliegues = await p.getByRole("link", { name: "Despliegues" }).count()
      return `${groups.join(",")} red:${red} despliegues:${despliegues}`
    }
    console.log("admin:", await look(admin))
    console.log("cobranza:", await look(cob))
    await b.close()
  } finally {
    console.log("cleanup:", (await db.query(`delete from team_members where id = $1`, [cobId])).rowCount)
    await db.end()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
