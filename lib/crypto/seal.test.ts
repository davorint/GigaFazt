import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
const { credKeySet, open, seal } = await import("./seal-server")

describe("seal / open", () => {
  afterEach(() => {
    delete process.env.ROUTER_CRED_KEY
  })

  it("round-trips and refuses tampering or another key", () => {
    process.env.ROUTER_CRED_KEY = "k-test"
    expect(credKeySet()).toBe(true)
    const s = seal("contraseña ñ 🔒")
    expect(s).toMatch(/^v1:[^:]+:[^:]+:[^:]+$/)
    expect(open(s)).toBe("contraseña ñ 🔒")
    const ct = s.split(":")[3]
    expect(open(`${s.slice(0, -ct.length)}${ct.startsWith("A") ? "B" : "A"}${ct.slice(1)}`)).toBe("")
    process.env.ROUTER_CRED_KEY = "other"
    expect(open(s)).toBe("")
  })

  it("refuses to seal without a key", () => {
    expect(credKeySet()).toBe(false)
    expect(() => seal("x")).toThrow("no-key")
    expect(open("v1:a:b:c")).toBe("")
  })
})
