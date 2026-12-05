import { describe, expect, it } from "vitest"
import { sniffManagedMime } from "./files"

const bytes = (s: string) => new TextEncoder().encode(s)

describe("files on a managed network's change log", () => {
  it("keeps pictures, PDFs and plain-text configuration exports", () => {
    expect(sniffManagedMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]))).toBe("image/png")
    expect(sniffManagedMime(bytes("%PDF-1.7\n"))).toBe("application/pdf")
    expect(sniffManagedMime(bytes("/ip address add address=1.1.1.1/24 interface=ether1\n# ñandú\n"))).toBe("text/plain")
  })

  it("refuses binaries and broken text", () => {
    expect(sniffManagedMime(new Uint8Array([0x2f, 0x69, 0x00, 0x70]))).toBeNull()
    expect(sniffManagedMime(new Uint8Array([0x2f, 0xc3, 0x28]))).toBeNull()
    expect(sniffManagedMime(new Uint8Array([]))).toBeNull()
  })
})
