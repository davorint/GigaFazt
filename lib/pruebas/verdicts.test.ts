import { describe, expect, it } from "vitest"
import { clampOutput, isVerdict, recent, roundTrip } from "./verdicts"

describe("Pruebas en equipo: judging the server's evidence", () => {
  const now = Date.parse("2026-12-02T12:00:00Z")
  it("recent: within the window counts, older or missing doesn't", () => {
    expect(recent("2026-12-02T11:58:00Z", 5, now)).toBe(true)
    expect(recent("2026-12-02T11:50:00Z", 5, now)).toBe(false)
    expect(recent("", 5, now)).toBe(false)
  })
  it("round trip: both actions done = works; one failed = doesn't; else still waiting", () => {
    expect(roundTrip(["done", "done"])).toBe(true)
    expect(roundTrip(["done", "error"])).toBe(false)
    expect(roundTrip(["done", "sent"])).toBeNull()
    expect(roundTrip([])).toBeNull()
  })
  it("only the three verdicts are accepted", () => {
    expect(isVerdict("pasa")).toBe(true)
    expect(isVerdict("falla")).toBe(true)
    expect(isVerdict("omitida")).toBe(true)
    expect(isVerdict("ok")).toBe(false)
  })
  it("output is cut to 20 KB", () => {
    expect(clampOutput("x".repeat(30000)).length).toBe(20000)
    expect(clampOutput("abc")).toBe("abc")
  })
})
