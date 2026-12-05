import { describe, expect, it } from "vitest"
import { mxDay, mxMonth, mxStamp } from "./mx-time"

describe("Mexico City dates of saved instants", () => {
  it("an evening in Mexico is still that day, not UTC's next one", () => {
    expect(mxDay("2026-12-01T02:30:00.000Z")).toBe("2026-11-30")
    expect(mxMonth("2026-12-01T02:30:00.000Z")).toBe("2026-11")
    expect(mxStamp("2026-12-01T02:30:00.000Z")).toBe("2026-11-30 20:30")
    expect(mxDay("2026-12-01T18:00:00.000Z")).toBe("2026-12-01")
  })
  it("plain dates and empty values", () => {
    expect(mxDay("2026-12-05")).toBe("2026-12-05")
    expect(mxDay("")).toBe("")
    expect(mxStamp("nope")).toBe("")
  })
})
