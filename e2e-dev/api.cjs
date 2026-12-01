// Every /api/interno route (review 2026-12-01): each exported method (1) without a session must refuse (401/403, or
// 404/405), never answer 2xx with data or 5xx; (2) with the admin session, junk input (bad JSON, wrong types, huge
// strings, odd query values) must get a 4xx, never a 5xx or a save. Routes that send messages, charge or invoice only
// get (1). Writes nothing: every junk body is refused.
const fs = require("node:fs"), path = require("node:path")
const root = "D:/CENTRALDEFIBRAS/centraldefibras"
const SP = process.env.SP
const B = "http://localhost:3000"
const cookie = fs.readFileSync(path.join(SP, "cookie.txt"), "utf8")
const routes = []
const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name === "route.ts") routes.push(p) } }
walk(path.join(root, "app/api/interno"))
// Open on purpose: sign-in, sign-out, and the cron/pinger ones guarded by their own secret.
const OPEN = new Set(["/api/interno/entrar", "/api/interno/salir"])
const SECRET = /respaldo-auto|wispdavor-diario|vigia|cobro-automatico|semanal|resumen/
const JUNK = [
  ["bad json", "{nope", "application/json"],
  ["array", "[1,2,3]", "application/json"],
  ["wrong types", JSON.stringify({ id: 5, kind: { a: 1 }, action: ["x"], accion: 9, clientId: null, changes: "x", amount: "abc", on: "yes" }), "application/json"],
  ["huge", JSON.stringify({ id: "x".repeat(200000), name: "y".repeat(200000) }), "application/json"],
  ["form junk", "a=1&b=2", "application/x-www-form-urlencoded"],
]
;(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(B + "/es"); break } catch { await new Promise((r) => setTimeout(r, 1000)) } }
  const out = []
  for (const f of routes.sort()) {
    const url = "/" + path.relative(path.join(root, "app"), path.dirname(f)).split(path.sep).join("/").replace(/\[[^\]]+\]/g, "wdtest-x")
    const src = fs.readFileSync(f, "utf8")
    const methods = [...src.matchAll(/export (?:async )?function (GET|POST|PUT|PATCH|DELETE)/g)].map((m) => m[1])
    for (const m of methods) {
      // 1. No session.
      const r = await fetch(B + url, { method: m, headers: { "content-type": "application/json" }, body: m === "GET" ? undefined : "{}", redirect: "manual" }).catch((e) => ({ status: "ERR " + e.message }))
      const ok = OPEN.has(url) ? r.status !== 500 : [401, 403, 404, 405].includes(r.status)
      if (!ok) out.push(`no session ${m} ${url} → ${r.status}${SECRET.test(url) ? " (secret route)" : ""}`)
      // 2. Junk with a session (never on routes that send messages, charge or invoice).
      if (OPEN.has(url) || (m !== "GET" && /resumen|semanal|cobro-automatico|wispdavor-diario|respaldo-auto|avisos|whatsapp|facturas|pagos-en-linea|vigia/.test(url))) continue
      if (m === "GET") {
        for (const q of ["?id=%00", "?dia=2026-13-45", "?kind=nope&since=-1", "?router=../../etc", "?" + "x=".repeat(1) + "y".repeat(5000)]) {
          const g = await fetch(B + url + q, { headers: { cookie: `gf_interno=${cookie}` } }).catch((e) => ({ status: "ERR " + e.message }))
          if (typeof g.status !== "number" || g.status >= 500) out.push(`junk GET ${url}${q.slice(0, 30)} → ${g.status}`)
        }
      } else {
        for (const [label, body, type] of JUNK) {
          const j = await fetch(B + url, { method: m, headers: { cookie: `gf_interno=${cookie}`, "content-type": type, "x-interno-nombre": "Prueba%20WD" }, body }).catch((e) => ({ status: "ERR " + e.message }))
          let detail = ""
          if (typeof j.status === "number" && j.status >= 500) try { detail = (await j.text()).slice(0, 140) } catch {}
          // 503 "r2-off": video storage not set up yet, a deliberate refusal.
          if (typeof j.status !== "number" || (j.status >= 500 && !(j.status === 503 && /r2-off/.test(detail)))) {
            out.push(`junk ${label} ${m} ${url} → ${j.status} ${detail}`)
          } else if (j.status < 300 && label !== "form junk" && !(m === "DELETE" && url.endsWith("/wdtest-x"))) out.push(`junk ${label} ${m} ${url} → ${j.status} accepted`)
        }
      }
    }
  }
  console.log(out.length ? out.join("\n") : "all refused cleanly")
  console.log("routes:", routes.length)
})()
