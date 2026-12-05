import { describe, expect, it } from "vitest"
import { newCarrier, newDevice } from "./model"
import { alertText, carrierName, gatewayStep, step, type DeviceState } from "./monitor"

const T = [{ deviceId: "d1", ip: "192.168.1.20" }]
const ping = (ip: string, received: number) => ({ ip, sent: 2, received, rtt: received ? 0.8 : null })
const run = (prev: DeviceState[], pings: ReturnType<typeof ping>[], targets = T) => step(new Map(prev.map((s) => [s.deviceId, s])), targets, pings, "2026-12-05T12:00:00.000Z")

describe("managed device states", () => {
  it("says nothing on first sight of a device that answers", () => {
    const r = run([], [ping("192.168.1.20", 2)])
    expect(r.states).toEqual([{ deviceId: "d1", ip: "192.168.1.20", up: true, misses: 0, rtt: 0.8, loss: 0, changedAt: "2026-12-05T12:00:00.000Z" }])
    expect(r.wentDown).toEqual([])
    expect(r.cameUp).toEqual([])
  })

  it("goes down after two reports without a reply, once", () => {
    const up = run([], [ping("192.168.1.20", 2)]).states
    const one = run(up, [ping("192.168.1.20", 0)])
    expect(one.states[0]).toMatchObject({ up: true, misses: 1 })
    expect(one.wentDown).toEqual([])
    const two = run(one.states, [ping("192.168.1.20", 0)])
    expect(two.states[0]).toMatchObject({ up: false, misses: 2 })
    expect(two.wentDown).toEqual(["d1"])
    const three = run(two.states, [ping("192.168.1.20", 0)])
    expect(three.wentDown).toEqual([])
    const back = run(three.states, [ping("192.168.1.20", 1)])
    expect(back.cameUp).toEqual(["d1"])
    expect(back.states[0]).toMatchObject({ up: true, misses: 0, loss: 0.5 })
  })

  it("ignores stray pings and asks for the list to be fixed", () => {
    const r = run([], [ping("192.168.1.20", 2), ping("192.168.1.99", 2)], [...T, { deviceId: "d2", ip: "192.168.1.30" }])
    expect(r.states.map((s) => s.deviceId)).toEqual(["d1"])
    expect(r.remove).toEqual(["192.168.1.99"])
    expect(r.add).toEqual([{ deviceId: "d2", ip: "192.168.1.30" }])
  })

  it("groups many devices in one alert", () => {
    const aps = Array.from({ length: 30 }, (_, i) => newDevice("ap", { ip: `192.168.1.${i + 10}` }))
    const sw = [newDevice("switch", { ip: "192.168.1.2" }), newDevice("switch", { ip: "192.168.1.3" })]
    const text = alertText("Hotel Prueba", [...aps, ...sw], [])!
    expect(text.split("\n").length).toBe(1)
    expect(text).toContain("30 access point")
    expect(text).toContain("2 switch")
    expect(alertText("Hotel Prueba", [], [])).toBeNull()
    const few = alertText("Hotel Prueba", [newDevice("ap", { location: "Lobby", ip: "192.168.1.20" })], [newDevice("switch", { model: "CRS326", ip: "192.168.1.2" })])!
    expect(few).toContain("Lobby (192.168.1.20)")
    expect(few).toContain("CRS326 (192.168.1.2)")
  })
})

describe("carriers of a managed site", () => {
  it("loses a carrier after two silent reports and gets it back", () => {
    const g = (ip: string, received: number) => ({ ip, sent: 5, received, rtt: received ? 3 : null })
    const a = gatewayStep(new Map(), [g("10.1.1.1", 5), g("10.2.2.1", 5)])
    const b = gatewayStep(new Map(a.states.map((s) => [s.ip, s])), [g("10.2.2.1", 5)])
    expect(b.lost).toEqual([])
    const c = gatewayStep(new Map(b.states.map((s) => [s.ip, s])), [g("10.1.1.1", 0), g("10.2.2.1", 5)])
    expect(c.lost).toEqual(["10.1.1.1"])
    const d = gatewayStep(new Map(c.states.map((s) => [s.ip, s])), [g("10.1.1.1", 5), g("10.2.2.1", 5)])
    expect(d.back).toEqual(["10.1.1.1"])
  })

  it("names a gateway after its carrier when it can tell", () => {
    expect(carrierName([newCarrier({ name: "Telmex" })], "10.1.1.1")).toBe("Telmex")
    const two = [newCarrier({ name: "Telmex", ip: "189.200.5.10" }), newCarrier({ name: "Totalplay", ip: "201.1.1.9" })]
    expect(carrierName(two, "189.200.5.1")).toBe("Telmex")
    expect(carrierName(two, "10.9.9.1")).toBe("10.9.9.1")
  })
})

describe("uptime from the packed history", () => {
  it("counts answered reports over 1, 7 and 30 days, hourly rows weighted by their 12 reports", async () => {
    const { uptimeOf } = await import("./monitor")
    const now = Date.parse("2026-12-05T12:00:00Z")
    const at = (h: number) => new Date(now - h * 3600000).toISOString()
    const rows = [
      { bucket: at(1), data: { d1: [0.8, 0], d2: [null, 1] } },
      { bucket: at(2), data: { d1: [null, 1], d2: [null, 1] } },
      { bucket: at(48), data: { d1: [0.9, 0] } },
    ]
    const hourly = [{ hour: at(24 * 20), data: { d1: [50, 1.2] } }]
    const u = uptimeOf(rows, hourly, now)
    expect(u.d1).toEqual({ d1: 0.5, d7: 2 / 3, d30: (2 + 6) / (3 + 12) })
    expect(u.d2).toEqual({ d1: 0, d7: 0, d30: 0 })
  })
})

describe("review fixes (gateways)", () => {
  it("forgets a gateway gone for 12 reports without an alert", () => {
    let prev = new Map([["10.1.1.1", { ip: "10.1.1.1", up: false, misses: 11 }]])
    const r = gatewayStep(prev, [{ ip: "10.2.2.1", sent: 5, received: 5, rtt: 3 }])
    expect(r.states.map((x) => x.ip)).toEqual(["10.2.2.1"])
    expect(r.forget).toEqual(["10.1.1.1"])
    expect(r.lost).toEqual([])
    prev = new Map([["10.1.1.1", { ip: "10.1.1.1", up: true, misses: 1 }]])
    expect(gatewayStep(prev, []).forget).toEqual([])
  })
})
