import { describe, expect, it } from "vitest"
import { parseNumber } from "./number"

describe("numbers as people type them (review 2026-12-01)", () => {
  it("a decimal comma is a decimal, not thousands", () => {
    expect(parseNumber("396,50")).toBe(396.5)
    expect(parseNumber("0,5")).toBe(0.5)
    expect(parseNumber("-19,8")).toBe(-19.8)
  })
  it("thousands with commas or dots, and both separators", () => {
    expect(parseNumber("1,000")).toBe(1000)
    expect(parseNumber("12,345,678")).toBe(12345678)
    expect(parseNumber("1.234.567")).toBe(1234567)
    expect(parseNumber("1,234.50")).toBe(1234.5)
    expect(parseNumber("1.234,50")).toBe(1234.5)
  })
  it("plain numbers, money signs and spaces", () => {
    expect(parseNumber("396")).toBe(396)
    expect(parseNumber("$ 1,596.00")).toBe(1596)
    expect(parseNumber("+3")).toBe(3)
    expect(parseNumber("−24")).toBe(-24)
    expect(parseNumber(".5")).toBe(0.5)
  })
  it("half typed: a trailing separator is the number so far", () => {
    expect(parseNumber("396,")).toBe(396)
    expect(parseNumber("1.")).toBe(1)
  })
  it("ambiguous or not a number", () => {
    for (const x of ["", "abc", "12,3456", "1,23,4", "1.2.3", "1e5", "--1"]) expect(parseNumber(x)).toBeNaN()
  })
})
