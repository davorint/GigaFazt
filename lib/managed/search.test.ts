import { describe, expect, it } from "vitest"
import { newDevice, newManagedSite } from "./model"
import { matchesSite } from "./search"

describe("searching managed networks", () => {
  const s = newManagedSite({ name: "Hotel Peñón", devices: [newDevice("ap", { serial: "UAP12345", mac: "24:5A:4C:00:00:01", ip: "192.168.1.20" })] })
  it("matches the site, owner, serial, IP and MAC however written, accents ignored", () => {
    expect(matchesSite(s, "Grupo Acme", "penon")).toBe(true)
    expect(matchesSite(s, "Grupo Acme", "acme")).toBe(true)
    expect(matchesSite(s, "", "uap12345")).toBe(true)
    expect(matchesSite(s, "", "192.168.1.20")).toBe(true)
    expect(matchesSite(s, "", "24-5a-4c-00-00-01")).toBe(true)
    expect(matchesSite(s, "", "245a4c000001")).toBe(true)
    expect(matchesSite(s, "", "hotel otro")).toBe(false)
    expect(matchesSite(s, "", "  ")).toBe(true)
  })
})
