import { describe, expect, it } from "vitest"
import { decodeManagedSite, monitorTargets, newDevice, newManagedSite, normalizeMac } from "./model"

describe("managed site model", () => {
  it("decodes junk without throwing and drops unmanaged kinds", () => {
    const s = decodeManagedSite({ devices: [{ kind: "camara", mac: "aa-bb-cc-dd-ee-ff", ip: "x" }, 3], status: "zzz" })
    expect(s).not.toBeNull()
    expect(s!.devices.length).toBe(0)
    expect(s!.status).toBe("activa")
    expect(decodeManagedSite("x")).toBeNull()
  })

  it("normalizes MAC addresses", () => {
    expect(normalizeMac("aa-bb-cc-dd-ee-ff")).toBe("AA:BB:CC:DD:EE:FF")
    expect(normalizeMac("aabb.ccdd.eeff")).toBe("AA:BB:CC:DD:EE:FF")
    expect(normalizeMac("zz")).toBe("")
  })

  it("lists the devices to ping", () => {
    const s = newManagedSite({
      devices: [
        newDevice("ap", { id: "d-retired", ip: "192.168.1.10", status: "retirado" }),
        newDevice("ap", { id: "d-off", ip: "192.168.1.11", monitor: false }),
        newDevice("ap", { id: "d-ok", ip: "192.168.1.20" }),
        newDevice("switch", { id: "d-same", ip: "192.168.1.20" }),
        newDevice("switch", { id: "d-bad", ip: "300.1.1.1" }),
      ],
    })
    expect(monitorTargets(s)).toEqual([{ deviceId: "d-ok", ip: "192.168.1.20" }])
    const many = newManagedSite({ devices: Array.from({ length: 200 }, (_, i) => newDevice("ap", { ip: `10.0.${Math.floor(i / 250)}.${(i % 250) + 1}` })) })
    expect(monitorTargets(many).length).toBe(128)
  })

  it("keeps no secret field through decode", () => {
    const s = decodeManagedSite({ devices: [{ id: "d1abcdef", kind: "ap", password: "x" }], carriers: [{ id: "c1abcdef", pass: "y" }] })
    expect(JSON.stringify(s)).not.toMatch(/"pass(word)?"/)
    expect(s!.devices[0].kind).toBe("ap")
  })

  it("round-trips a full site", () => {
    const s = newManagedSite({ name: "Hotel Prueba", devices: [newDevice("router", { mac: "AA:BB:CC:00:11:22", access: [{ kind: "https", port: 443, account: "" }] })] })
    expect(decodeManagedSite(JSON.parse(JSON.stringify(s)))).toEqual(s)
  })
})

describe("review fixes (record size)", () => {
  it("keeps a site's record well under the 2 MB sync limit", () => {
    const big = "x".repeat(10000)
    const s = decodeManagedSite({ changes: Array.from({ length: 900 }, (_, i) => ({ id: `ch-${String(i).padStart(6, "0")}`, what: big, why: big, before: big, after: big })) })!
    expect(s.changes.length).toBe(500)
    expect(JSON.stringify(s).length).toBeLessThan(1_500_000)
  })
})
