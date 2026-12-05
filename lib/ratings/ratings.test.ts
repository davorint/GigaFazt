import { describe, expect, it } from "vitest"
import { decodeClient } from "../clients/model"
import { asksRating, decodeRating, installedOn, ratingStats } from "./model"

const client = (start: string, status = "activo") => decodeClient({ id: "11111111-1111-4111-8111-111111111111", kind: "residencial", name: "A", services: [{ id: "s", plan: "500M", monthly: 496, start, status }], createdAt: "", updatedAt: "" })!

describe("ratings", () => {
  it("asks once, within 90 days of the installation, never before it", () => {
    expect(installedOn(client("2026-11-20"), "2026-12-05")).toBe("2026-11-20")
    expect(asksRating(client("2026-11-20"), "2026-12-05", false)).toBe(true)
    expect(asksRating(client("2026-11-20"), "2026-12-05", true)).toBe(false)
    expect(asksRating(client("2026-01-10"), "2026-12-05", false)).toBe(false)
    expect(asksRating(client("2026-12-20"), "2026-12-05", false)).toBe(false)
    expect(asksRating(client("2026-11-20", "cancelado"), "2026-12-05", false)).toBe(false)
  })
  it("1–5 whole stars; the comment trimmed and cleaned", () => {
    expect(decodeRating({ stars: 4, comment: "  muy bien\u0007 " })).toEqual({ stars: 4, comment: "muy bien" })
    expect(decodeRating({ stars: 0 })).toBeNull()
    expect(decodeRating({ stars: 3.5 })).toBeNull()
    expect(decodeRating({ stars: 5, comment: 7 })).toBeNull()
  })
  it("average since a date and the count of each star", () => {
    const r = (stars: number, createdAt: string) => ({ id: createdAt, clientId: "c", clientName: "", stars, comment: "", createdAt })
    const s = ratingStats([r(5, "2026-12-01"), r(2, "2026-11-01"), r(4, "2026-06-01")], "2026-09-01")
    expect(s).toEqual({ avg: 3.5, count: 2, byStars: [0, 1, 0, 0, 1] })
  })
})
