import { describe, expect, it } from "vitest"
import { candidates, othersCount, type SeenRow } from "./discovery"
import { newDevice, newManagedSite } from "./model"
import { vendorOf } from "./oui"

const row = (p: Partial<SeenRow>): SeenRow => ({ mac: "", ip: "", iface: "", host: "", identity: "", platform: "", neighbor: false, static: false, lastSeen: "2026-12-05T12:00:00.000Z", ...p })

describe("devices found on a managed network", () => {
  it("names networking brands by their MAC prefix", () => {
    expect(vendorOf("24:5A:4C:12:34:56")).toBe("Ubiquiti")
    expect(vendorOf("24-5a-4c-12-34-56")).toBe("Ubiquiti")
    expect(vendorOf("02:11:22:33:44:55")).toBeNull()
  })

  it("lists brand devices, neighbors and static leases; counts the rest", () => {
    const site = newManagedSite({ devices: [newDevice("ap", { mac: "24:5A:4C:00:00:01" })], ignoredMacs: ["24:5A:4C:00:00:02"] })
    const seen = [
      row({ mac: "24:5A:4C:00:00:01", ip: "192.168.1.20" }),
      row({ mac: "24:5A:4C:00:00:02", ip: "192.168.1.21" }),
      row({ mac: "24:5A:4C:00:00:03", ip: "192.168.1.22" }),
      row({ mac: "02:11:22:33:44:55", ip: "192.168.1.100" }),
      row({ mac: "02:11:22:33:44:66", ip: "192.168.1.2", neighbor: true, identity: "SW-Piso1", platform: "MikroTik" }),
      row({ mac: "02:11:22:33:44:77", ip: "192.168.1.50", static: true, host: "printer" }),
    ]
    expect(candidates(seen, site).map((c) => [c.mac, c.reason])).toEqual([
      ["24:5A:4C:00:00:03", "marca"],
      ["02:11:22:33:44:66", "vecino"],
      ["02:11:22:33:44:77", "fija"],
    ])
    expect(othersCount(seen, site)).toBe(1)
  })
})

describe("merging what the router saw", () => {
  it("joins the ARP, lease and neighbor lines of one MAC", async () => {
    const { mergeSeen } = await import("./discovery")
    const m = mergeSeen([
      { source: "a", mac: "AA:BB:CC:00:11:22", ip: "192.168.1.2", iface: "bridge", host: "", identity: "", platform: "", static: false },
      { source: "n", mac: "AA:BB:CC:00:11:22", ip: "", iface: "ether2", host: "", identity: "SW-Piso1", platform: "MikroTik", static: false },
      { source: "l", mac: "AA:BB:CC:00:11:22", ip: "192.168.1.2", iface: "", host: "sw1", identity: "", platform: "", static: true },
      { source: "a", mac: "AA:BB:CC:00:11:33", ip: "192.168.1.9", iface: "bridge", host: "", identity: "", platform: "", static: false },
    ])
    expect(m).toEqual([
      { mac: "AA:BB:CC:00:11:22", ip: "192.168.1.2", iface: "bridge", host: "sw1", identity: "SW-Piso1", platform: "MikroTik", neighbor: true, static: true },
      { mac: "AA:BB:CC:00:11:33", ip: "192.168.1.9", iface: "bridge", host: "", identity: "", platform: "", neighbor: false, static: false },
    ])
  })
})
