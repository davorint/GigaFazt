import { describe, expect, it } from "vitest"
import { SLOT_VIEW_KEYS, checkSecret, generatePassword, slotView } from "./secrets"

const ok = { slotId: "dev-abc123", label: "Admin web", user: "admin", pass: "S3creta!", extra: "", reason: "" }

describe("managed secrets (pure)", () => {
  it("accepts a well-formed login and refuses bad ones", () => {
    expect(checkSecret(ok)).toEqual(ok)
    expect(checkSecret({ ...ok, pass: "" })).toBe("bad-input")
    expect(checkSecret({ ...ok, label: "x".repeat(61) })).toBe("bad-input")
    expect(checkSecret({ ...ok, slotId: "../etc" })).toBe("bad-input")
    expect(checkSecret({ ...ok, pass: "x".repeat(501) })).toBe("bad-input")
    expect(checkSecret("nope")).toBe("bad-input")
  })

  it("a slot view never carries secret material", () => {
    const v = slotView({ id: "sec-abc123", site_id: "s", slot_id: "dev-abc123", label: "SSH", user_sealed: "v1:a:b:c", pass_sealed: "v1:d:e:f", extra_sealed: "", replaces_id: "", reason: "", created_at: new Date("2026-12-05T12:00:00Z"), created_by: "Ana", retired_at: null })
    expect(Object.keys(v).sort()).toEqual([...SLOT_VIEW_KEYS].sort())
    expect(JSON.stringify(v)).not.toMatch(/v1:/)
    expect(v).toMatchObject({ hasUser: true, retired: false, createdAt: "2026-12-05T12:00:00.000Z" })
  })

  it("generates strong passwords without look-alikes", () => {
    const a = generatePassword(20)
    expect(a).toHaveLength(20)
    expect(a).not.toMatch(/[0O1lI]/)
    expect(generatePassword(20)).not.toBe(a)
  })
})
