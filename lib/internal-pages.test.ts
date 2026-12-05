import { pbkdf2Sync, randomBytes } from "node:crypto"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { matchInternal } from "./internal-pages"

describe("/interno routes", () => {
  it("everything under /interno, served from the Spanish route", () => {
    expect(matchInternal("/interno")).toEqual({ rewriteTo: "/es/interno", open: false })
    expect(matchInternal("/interno/equipos-telecom")).toEqual({ rewriteTo: "/es/interno/equipos-telecom", open: false })
    expect(matchInternal("/interno/equipos-telecom/mikrotik/scripts")).toEqual({ rewriteTo: "/es/interno/equipos-telecom/mikrotik/scripts", open: false })
    expect(matchInternal("/interno/equipos-telecom/mikrotik/guia")).toEqual({ rewriteTo: "/es/interno/equipos-telecom/mikrotik/guia", open: false })
    expect(matchInternal("/interno/equipos-telecom/olt-huawei")).toEqual({ rewriteTo: "/es/interno/equipos-telecom/olt-huawei", open: false })
    expect(matchInternal("/interno/equipos-telecom/calculadora")).toEqual({ rewriteTo: "/es/interno/equipos-telecom/calculadora", open: false })
    expect(matchInternal("/interno/equipos-telecom/olt-huawei.rsc")).toEqual({ rewriteTo: "/es/interno/equipos-telecom/olt-huawei.rsc", open: false })
    expect(matchInternal("/interno.rsc")).toEqual({ rewriteTo: "/es/interno.rsc", open: false })
    expect(matchInternal("/es/interno/levantamientos")).toEqual({ rewriteTo: null, open: false })
    expect(matchInternal("/en/interno/levantamientos")).toEqual({ rewriteTo: null, open: false })
  })
  it("any capitalization", () => {
    expect(matchInternal("/INTERNO/Equipos-Telecom/MikroTik/Scripts")).toEqual({ rewriteTo: "/es/interno/equipos-telecom/mikrotik/scripts", open: false })
    expect(matchInternal("/ES/Interno/Levantamientos")).toEqual({ rewriteTo: "/es/interno/levantamientos", open: false })
    expect(matchInternal("/interno/Equipos-Telecom/OLT-Huawei")).toEqual({ rewriteTo: "/es/interno/equipos-telecom/olt-huawei", open: false })
  })
  it("the old tool addresses are gone (owner, 2026-11-20: no redirects); they end in a 404", () => {
    for (const old of ["mikrotik", "mikrotik-optimo", "olt", "calculadora", "routers"]) expect(matchInternal(`/interno/${old}`)).toEqual({ rewriteTo: `/es/interno/${old}`, open: false })
  })
  it("MikroTik has its own section inside Equipos de Telecom (owner, 2026-11-20)", () => {
    expect(matchInternal("/interno/equipos-telecom/mikrotik")).toEqual({ rewriteTo: "/es/interno/equipos-telecom/mikrotik", open: false })
    expect(matchInternal("/Interno/Equipos-Telecom/MIKROTIK/Guia")).toEqual({ rewriteTo: "/es/interno/equipos-telecom/mikrotik/guia", open: false })
    expect(matchInternal("/es/interno/equipos-telecom/mikrotik/scripts")).toEqual({ rewriteTo: null, open: false })
    // The old addresses are gone (404).
    expect(matchInternal("/interno/equipos-telecom/guia-mikrotik")?.rewriteTo).toBe("/es/interno/equipos-telecom/guia-mikrotik")
  })
  it("admin pages and their other spellings", () => {
    expect(matchInternal("/interno/admin/notas")).toEqual({ rewriteTo: "/es/interno/admin/notas", open: false })
    expect(matchInternal("/Interno/Admin/Post-It")).toEqual({ rewriteTo: "/es/interno/admin/notas", open: false })
    expect(matchInternal("/es/interno/admin/notes")).toEqual({ rewriteTo: "/es/interno/admin/notas", open: false })
  })
  it("only the sign-in page is open", () => {
    expect(matchInternal("/interno/entrar")?.open).toBe(true)
    expect(matchInternal("/Interno/Entrar.rsc")).toEqual({ rewriteTo: "/es/interno/entrar.rsc", open: true })
    expect(matchInternal("/interno/otra")?.open).toBe(false)
  })
  it("the old addresses are not internal pages any more", () => {
    expect(["/mikrotik", "/mikrotik-optimo", "/calculadora", "/olt", "/es/mikrotik", "/es/olt", "/internos", "/x/interno", "/es/planes"].map(matchInternal)).toEqual(Array(9).fill(null))
  })
})

// A throwaway password and secret set through the host variables, so the real ones never appear in the repository.
describe("/interno password", () => {
  const PASS = "clave-de-prueba-larga"
  const ITER = 100_000
  const hashOf = (pass: string, salt = randomBytes(16)) => `pbkdf2-sha256:${ITER}:${salt.toString("base64url")}:${pbkdf2Sync(pass, salt, ITER, 32, "sha256").toString("base64url")}`
  const HASH = hashOf(PASS)
  const SECRET = randomBytes(32).toString("base64url")
  let auth: typeof import("./internal-auth")
  beforeAll(async () => {
    vi.stubEnv("INTERNO_PASS_HASH", HASH)
    vi.stubEnv("INTERNO_SESSION_SECRET", SECRET)
    vi.resetModules()
    auth = await import("./internal-auth")
  })
  afterEach(() => {
    vi.stubEnv("INTERNO_PASS_HASH", HASH)
    vi.stubEnv("INTERNO_SESSION_SECRET", SECRET)
  })
  afterAll(() => {
    vi.unstubAllEnvs()
  })
  it("a session says who and when it was signed in (owner review 2026-11-20)", async () => {
    const at = Date.UTC(2026, 10, 20, 12, 0, 0)
    const s = await auth.sessionOf(await auth.newSession(at, "member-0001"), at + 1000)
    expect(s).toEqual({ member: "member-0001", issuedAt: at })
    expect((await auth.sessionOf(await auth.newSession(at), at + 1000))?.member).toBe("")
  })
  it("accepts the password and nothing else", async () => {
    expect(auth.authConfigured()).toBe(true)
    expect(await auth.passwordOk(PASS)).toBe(true)
    for (const p of ["", PASS.toUpperCase(), `${PASS} `, "otra"]) expect(await auth.passwordOk(p)).toBe(false)
  })
  it("without both host values (or with a weak hash) nobody signs in", async () => {
    const session = await auth.newSession()
    for (const [k, v] of [["INTERNO_PASS_HASH", ""], ["INTERNO_SESSION_SECRET", ""], ["INTERNO_SESSION_SECRET", "corto"], ["INTERNO_PASS_HASH", HASH.replace(`:${ITER}:`, ":1000:")], ["INTERNO_PASS_HASH", "764ebace7c0c2e46a186386509c724d3fe61d2b33804aa5b40c3b0391cca1307"]]) {
      vi.stubEnv(k, v)
      expect(auth.authConfigured()).toBe(false)
      expect(await auth.passwordOk(PASS)).toBe(false)
      expect(await auth.cookieOk(session)).toBe(false)
      await expect(auth.newSession()).rejects.toThrow()
      vi.stubEnv("INTERNO_PASS_HASH", HASH)
      vi.stubEnv("INTERNO_SESSION_SECRET", SECRET)
    }
  })
  it("a session is signed, random, expires, and doesn't come from the password", async () => {
    const now = Date.now()
    const a = await auth.newSession(now)
    const b = await auth.newSession(now)
    expect(a).not.toBe(b)
    expect(a).not.toContain(PASS)
    expect(await auth.cookieOk(a, now)).toBe(true)
    expect(await auth.cookieOk(a, now + (auth.AUTH_DAYS - 1) * 86_400_000)).toBe(true)
    expect(await auth.cookieOk(a, now + (auth.AUTH_DAYS * 86_400_000) + 1000)).toBe(false)
    const [exp, nonce, member, sig] = a.split(".")
    expect(member).toBe("-")
    // A later expiry, another nonce or another signature: refused.
    expect(await auth.cookieOk(`${Number(exp) + 86_400}.${nonce}.${member}.${sig}`, now)).toBe(false)
    expect(await auth.cookieOk(`${exp}.${b.split(".")[1]}.${member}.${sig}`, now)).toBe(false)
    expect(await auth.cookieOk(`${exp}.${nonce}.${member}.${b.split(".")[3]}`, now)).toBe(false)
    for (const x of [undefined, "", "x", "1.2", "a.b.c", "a.b.c.d", HASH, SECRET, `${a}.x`]) expect(await auth.cookieOk(x, now)).toBe(false)
  })
  it("a team member's session says who it is, and the member can't be swapped", async () => {
    const now = Date.now()
    const id = "3f1c2a4e-1111-4222-8333-944455556666"
    const s = await auth.newSession(now, id)
    expect(await auth.sessionOf(s, now)).toMatchObject({ member: id })
    expect(await auth.sessionOf(await auth.newSession(now), now)).toMatchObject({ member: "" })
    const [exp, nonce, , sig] = s.split(".")
    expect(await auth.sessionOf(`${exp}.${nonce}.otro-miembro-1.${sig}`, now)).toBeNull()
    expect(await auth.sessionOf(`${exp}.${nonce}.-.${sig}`, now)).toBeNull()
  })
  it("a new password or a new secret signs everyone out", async () => {
    const s = await auth.newSession()
    vi.stubEnv("INTERNO_PASS_HASH", hashOf("otra-clave-larga-123"))
    expect(await auth.cookieOk(s)).toBe(false)
    vi.stubEnv("INTERNO_PASS_HASH", HASH)
    expect(await auth.cookieOk(s)).toBe(true)
    vi.stubEnv("INTERNO_SESSION_SECRET", randomBytes(32).toString("base64url"))
    expect(await auth.cookieOk(s)).toBe(false)
  })
  it("after signing in, only pages under /interno", () => {
    expect(auth.safeNext("/interno/olt")).toBe("/interno/olt")
    expect(auth.safeNext("/interno")).toBe("/interno")
    expect(auth.safeNext("/interno/equipos-telecom/mikrotik/guia")).toBe("/interno/equipos-telecom/mikrotik/guia")
    for (const x of ["https://evil.example", "//evil.example", "/es/planes", "/interno/../x", "/interno/olt?x", null]) expect(auth.safeNext(x)).toBe("/interno")
  })
})

describe("Software (owner, 2026-11-21)", () => {
  it("routes: /interno/software/<davorolt|wispdavor> in any case", () => {
    expect(matchInternal("/INTERNO/Software/DavorOLT")).toEqual({ rewriteTo: "/es/interno/software/davorolt", open: false })
    expect(matchInternal("/interno/software/WispDavor")).toEqual({ rewriteTo: "/es/interno/software/wispdavor", open: false })
  })
})

describe("Guías (owner, 2026-11-21)", () => {
  it("routes: /interno/guias/utp in any case", () => {
    expect(matchInternal("/Interno/Guias/UTP")).toEqual({ rewriteTo: "/es/interno/guias/utp", open: false })
  })
})

describe("Redes administradas address", () => {
  it("is an admin page with short aliases", async () => {
    const { matchInternal } = await import("./internal-pages")
    expect(matchInternal("/interno/admin/redes-administradas")).not.toBeNull()
    expect(matchInternal("/interno/admin/redes")?.rewriteTo).toMatch(/\/interno\/admin\/redes-administradas$/)
    expect(matchInternal("/interno/admin/administradas")?.rewriteTo).toMatch(/\/interno\/admin\/redes-administradas$/)
  })
})
