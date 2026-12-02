// Every /interno page at 390 and 1440 px (owner 2026-12-01: "check all the /interno pages for errors"): page errors,
// console errors and warnings (missing messages), failed requests, horizontal overflow, elements wider than the screen,
// unnamed buttons/links/fields, duplicate ids, small tap targets on the phone, "Sin acceso" where an admin should get in.
// Read-only: it only opens pages. Output: one line per page with what it found, then a summary; screenshots in SP/shots
// (removed with SP when run.mjs ends: set KEEP_SHOTS to a folder to copy them there). Not in the default run (slow):
// `ONLY=crawl.cjs npm run e2e:dev`; PAGES=/interno/a,/interno/b and WIDTHS=390 narrow it, ALLTOOLS=1 opens all 49 DavorOLT tools,
// SHARD=k/n splits the pages, SEED=file.json fills this browser with records.
const { createRequire } = require("node:module")
const req = createRequire(require("node:path").join(__dirname, "..", "package.json"))
// BROWSER=webkit|firefox: Safari's and Firefox's engines (default Chromium).
const pw = req("playwright")
const chromium = pw[process.env.BROWSER || "chromium"]
const fs = require("node:fs"), path = require("node:path")
const SP = process.env.SP, BASE = "http://localhost:3000"
const root = path.join(__dirname, "..")
const cookie = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")

const SHOWN_BRACES = { "/interno/software/wispdavor/facturas": ["{plan}", "{mes}"] }

const pages = () => {
  const dir = path.join(root, "app", "[locale]", "interno")
  const out = []
  const walk = (d) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      if (f.isDirectory()) walk(path.join(d, f.name))
      else if (f.name === "page.tsx") out.push("/interno" + path.relative(dir, d).split(path.sep).map((s) => "/" + s).join("").replace(/\/$/, ""))
    }
  }
  walk(dir)
  const slugs = [...fs.readFileSync(path.join(root, "lib", "davorolt", "catalog.ts"), "utf8").matchAll(/slug: "([^"]+)"/g)].map((m) => m[1])
  return out.flatMap((p) => (p.includes("[tool]") ? (process.env.ALLTOOLS ? slugs : slugs.slice(0, 6)).map((s) => p.replace("[tool]", s)) : [p])).sort()
}

;(async () => {
  for (let i = 0; i < 60; i++) { try { await fetch(BASE + "/es"); break } catch { await new Promise((r) => setTimeout(r, 1000)) } }
  // SHARD=k/n: every n-th page from the k-th (several copies in parallel).
  const [k, n] = (process.env.SHARD || "0/1").split("/").map(Number)
  const list = (process.env.PAGES ? process.env.PAGES.split(",") : pages()).filter((_, i) => i % n === k)
  const shots = path.join(SP, "shots")
  fs.mkdirSync(shots, { recursive: true })
  const browser = await chromium.launch()
  const summary = []
  for (const width of (process.env.WIDTHS || "390,1440").split(",").map(Number)) {
    const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1 })
    await ctx.addCookies([{ name: "gf_interno", value: cookie, domain: "localhost", path: "/" }])
    // SEED=<json of localStorage key → list>: records put in this browser only (sync writes are then blocked, so none reach the database).
    const seed = process.env.SEED ? JSON.parse(fs.readFileSync(process.env.SEED, "utf8")) : null
    await ctx.addInitScript((seed) => { try { localStorage.setItem("gigafazt-sync", JSON.stringify({ name: "Prueba WD" })); for (const [k, list] of Object.entries(seed ?? {})) localStorage.setItem(k, JSON.stringify({ v: 1, list })) } catch {} }, seed)
    if (seed) await ctx.route("**/api/**", (route) => { const r = route.request(); if (r.method() === "GET") return route.continue(); if (r.url().endsWith("/api/interno/sync")) return route.continue({ postData: JSON.stringify({ ...JSON.parse(r.postData() || "{}"), changes: [] }) }); return route.abort() })
    for (const p of list) {
      const page = await ctx.newPage()
      const errs = [], bad = []
      page.on("pageerror", (e) => errs.push("pageerror: " + e.message.slice(0, 200)))
      // The 404 page's footer logo travels as a preload hint with every page (Next.js): not this page's doing.
      page.on("console", (m) => { if ((m.type() === "error" || m.type() === "warning") && !/gigafazt-lockup|GL Driver Message/.test(m.text())) errs.push(`${m.type()}: ${m.text().slice(0, 200)}`) })
      page.on("response", (r) => { if (r.status() >= 400 && !r.url().includes("/_vercel/")) bad.push(`${r.status()} ${r.url().replace(BASE, "")}`) })
      try {
        await page.goto(BASE + p, { waitUntil: "load", timeout: 45000 })
      } catch (e) { errs.push("goto: " + e.message.slice(0, 120)) }
      await page.waitForTimeout(2500)
      const r = await page.evaluate((phone) => {
        const vw = document.documentElement.clientWidth
        const overflow = document.documentElement.scrollWidth - vw
        const name = (el) => (el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") && document.getElementById(el.getAttribute("aria-labelledby"))?.textContent || el.textContent || el.getAttribute("title") || el.querySelector("img[alt],svg[aria-label]")?.getAttribute("alt") || "").trim()
        const desc = (el) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${el.className && typeof el.className === "string" ? "." + el.className.split(" ").slice(0, 3).join(".") : ""}`
        const visible = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !el.closest("[hidden],[inert],.sr-only") }
        const wide = []
        for (const el of document.querySelectorAll("body *")) {
          const b = el.getBoundingClientRect()
          if (b.right > vw + 1 && b.width > 0 && visible(el)) {
            let a = el.parentElement, clipped = false
            while (a && a !== document.body) { const o = getComputedStyle(a).overflowX; if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") { clipped = true; break } a = a.parentElement }
            if (!clipped && getComputedStyle(el).position !== "fixed") wide.push(desc(el) + " " + Math.round(b.right - vw))
          }
        }
        const unnamed = [...document.querySelectorAll("button, a[href], [role=button]")].filter((el) => visible(el) && !name(el)).map(desc)
        // aria-hidden inputs are a component's own mirror of a labeled control (Base UI switches), not a field.
        const fields = [...document.querySelectorAll("input:not([type=hidden]):not([aria-hidden=true]), select, textarea")].filter((el) => {
          if (el.type === "file" || !visible(el) && el.type !== "checkbox" && el.type !== "radio") return false
          return !(el.labels?.length || el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("title"))
        }).map(desc)
        const ids = {}
        for (const el of document.querySelectorAll("[id]")) ids[el.id] = (ids[el.id] || 0) + 1
        const dup = Object.entries(ids).filter(([, n]) => n > 1).map(([k, n]) => `${k}×${n}`)
        const small = phone ? [...document.querySelectorAll("button, a[href], select, input[type=checkbox]:not([aria-hidden=true]), input[type=radio]:not([aria-hidden=true]), summary")].filter((el) => {
          if (!visible(el)) return false
          // A bigger tap area drawn by a pseudo-element (after:-inset-…) counts.
          if (/after:-inset/.test(String(el.className))) return false
          if (el.matches("input[type=checkbox],input[type=radio]") && el.closest("label")) return false
          if (el.tagName === "A" && getComputedStyle(el).display === "inline" && el.closest("p,li,span")) return false
          const b = el.getBoundingClientRect(); return b.height < 24 || b.width < 24
        }).map((el) => desc(el) + ` ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)} "${name(el).slice(0, 20)}"`) : []
        const text = document.body.innerText
        return {
          overflow, wide: wide.slice(0, 6), unnamed: unnamed.slice(0, 6), fields: fields.slice(0, 6), dup: dup.slice(0, 6), small: small.slice(0, 8),
          noAccess: /Sin acceso/.test(text), raw: (text.match(/\b[a-z]+(\.[a-zA-Z0-9]+){2,}\b/g) || []).filter((s) => !/\.(com|mx|net|org|io|app|dev|js|ts|tsx|json|pdf|rsc)\b/.test(s) && !/\.\d+$/.test(s)).slice(0, 6),
          placeholders: (text.match(/(?<!\{)\{[a-zA-Z]+\}(?!\})|undefined|NaN|\[object Object\]|Invalid Date/g) || []).slice(0, 6), h1: document.querySelectorAll("h1").length, title: document.title,
        }
      }, width < 600).catch((e) => ({ evalError: e.message }))
      const file = p.replace(/\//g, "_").replace(/^_/, "") + `-${width}.png`
      await page.screenshot({ path: path.join(shots, file), fullPage: true }).catch(() => undefined)
      const issues = []
      if (errs.length) issues.push("errors " + JSON.stringify([...new Set(errs)].slice(0, 5)))
      if (bad.length) issues.push("http " + JSON.stringify([...new Set(bad)].slice(0, 5)))
      if (r.evalError) issues.push("eval " + r.evalError)
      else {
        if (r.overflow > 0) issues.push(`overflow ${r.overflow}`)
        // Words in braces a page shows on purpose (the fields a template fills in).
        r.placeholders = r.placeholders.filter((x) => !(SHOWN_BRACES[p] ?? []).includes(x))
        for (const k of ["wide", "unnamed", "fields", "dup", "small", "raw", "placeholders"]) if (r[k].length) issues.push(`${k} ${JSON.stringify(r[k])}`)
        if (r.noAccess) issues.push("Sin acceso shown")
        if (r.h1 !== 1) issues.push(`h1 count ${r.h1}`)
        // The internal software keeps its own name in the tab (WispDavor, DavorOLT).
        if (!/GigaFazt|· WispDavor$|· DavorOLT$/.test(r.title)) issues.push(`title "${r.title}"`)
      }
      console.log(`${issues.length ? "✗" : "✓"} ${width} ${p}${issues.length ? "\n    " + issues.join("\n    ") : ""}`)
      if (issues.length) summary.push(`${width} ${p}`)
      await page.close()
    }
    await ctx.close()
  }
  await browser.close()
  if (process.env.KEEP_SHOTS) fs.cpSync(shots, process.env.KEEP_SHOTS, { recursive: true })
  console.log(`\npages with findings: ${summary.length}`)
})()
