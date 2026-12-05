import { describe, expect, it } from "vitest"
import { newLan } from "./model"
import { allocate, siteBlock, slotsNeeded, translatedBase, translatedCidr, translatedIp } from "./translate"

describe("address translation", () => {
  it("gives each site a /20 in 10.80.0.0/12", () => {
    expect(siteBlock(1)).toBe("10.80.16.0/20")
    expect(siteBlock(3)).toBe("10.80.48.0/20")
    expect(siteBlock(253)).toBe("10.95.208.0/20")
    expect(translatedBase(3, 0)).toBe("10.80.48.0")
  })

  it("counts the /24 slots a subnet needs", () => {
    expect(slotsNeeded("192.168.1.0/24")).toBe(1)
    expect(slotsNeeded("192.168.10.0/23")).toBe(2)
    expect(slotsNeeded("10.0.0.0/22")).toBe(4)
    expect(slotsNeeded("192.168.1.128/25")).toBe(1)
    expect(slotsNeeded("10.0.0.0/21")).toBeNull()
    expect(slotsNeeded("192.168.1.0")).toBeNull()
  })

  it("maps a real address into the site's block", () => {
    expect(translatedIp(3, newLan({ subnet: "192.168.1.0/24", slot: 0 }), "192.168.1.20")).toBe("10.80.48.20")
    expect(translatedIp(3, newLan({ subnet: "192.168.10.0/23", slot: 2 }), "192.168.11.5")).toBe("10.80.51.5")
    expect(translatedIp(3, newLan({ subnet: "192.168.1.128/25", slot: 1 }), "192.168.1.130")).toBe("10.80.49.130")
    expect(translatedIp(3, newLan({ subnet: "192.168.1.0/24", slot: 0 }), "192.168.2.20")).toBeNull()
    expect(translatedIp(3, newLan({ subnet: "192.168.1.0/24", slot: null }), "192.168.1.20")).toBeNull()
  })

  it("gives the translated block with the real prefix", () => {
    expect(translatedCidr(3, newLan({ subnet: "192.168.1.0/24", slot: 0 }))).toBe("10.80.48.0/24")
    expect(translatedCidr(3, newLan({ subnet: "192.168.1.128/25", slot: 1 }))).toBe("10.80.49.128/25")
    expect(translatedCidr(3, newLan({ subnet: "192.168.10.0/23", slot: 2 }))).toBe("10.80.50.0/23")
    expect(translatedCidr(3, newLan({ subnet: "192.168.10.0/23", slot: null }))).toBeNull()
  })

  it("refuses overlap and anything larger than /22", () => {
    const r = allocate([newLan({ id: "lan-aaaaaa", subnet: "192.168.1.0/24" }), newLan({ id: "lan-bbbbbb", subnet: "192.168.1.128/25" }), newLan({ id: "lan-cccccc", subnet: "10.0.0.0/21" }), newLan({ id: "lan-dddddd", subnet: "nope" })])
    expect(r.lans.map((l) => l.slot)).toEqual([0, null, null, null])
    expect(r.refused).toEqual([
      { lanId: "lan-bbbbbb", reason: "overlap" },
      { lanId: "lan-cccccc", reason: "too-big" },
      { lanId: "lan-dddddd", reason: "invalid" },
    ])
  })

  it("keeps given slots, aligns runs and stops when full", () => {
    const r = allocate([newLan({ subnet: "172.16.5.0/24", slot: 5 }), newLan({ subnet: "192.168.10.0/23" }), ...Array.from({ length: 15 }, (_, i) => newLan({ subnet: `10.1.${i}.0/24` }))])
    expect(r.lans[0].slot).toBe(5)
    expect(r.lans[1].slot).toBe(0)
    const given = r.lans.map((l) => l.slot).filter((x) => x !== null)
    expect(new Set(given).size).toBe(given.length)
    expect(given.length).toBe(15)
    expect(r.refused.filter((x) => x.reason === "full").length).toBe(2)
  })
})

describe("allocation priority and reserved ranges (review)", () => {
  it("keeps the LAN already holding a slot when an earlier one is edited to overlap it", () => {
    const r = allocate([newLan({ id: "lan-edited", subnet: "192.168.1.0/24" }), newLan({ id: "lan-pasted", subnet: "192.168.1.0/24", slot: 3 })])
    expect(r.lans.find((l) => l.id === "lan-pasted")!.slot).toBe(3)
    expect(r.refused).toEqual([{ lanId: "lan-edited", reason: "overlap" }])
  })

  it("refuses LANs that collide with the VPN's own addresses", () => {
    const r = allocate([newLan({ id: "lan-tunnel", subnet: "10.77.0.0/24" }), newLan({ id: "lan-staff", subnet: "10.77.1.0/25" }), newLan({ id: "lan-mapped", subnet: "10.80.16.0/24" })])
    expect(r.refused.map((x) => x.reason)).toEqual(["reserved", "reserved", "reserved"])
  })
})
