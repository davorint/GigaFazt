import { describe, expect, it } from "vitest"
import { MAX_IFACES, ifDelta, parseHw, parseUptime, rollRange } from "./hardware"
import { agentScript, parseReport } from "./routers"

describe("WireGuard dashboard: router hardware lines", () => {
  it("reads RouterOS uptimes", () => {
    expect(parseUptime("45s")).toBe(45)
    expect(parseUptime("3h2m1s")).toBe(3 * 3600 + 2 * 60 + 1)
    expect(parseUptime("1w2d03:04:05")).toBe(7 * 86400 + 2 * 86400 + 3 * 3600 + 4 * 60 + 5)
    expect(parseUptime("2d00:00:01")).toBe(2 * 86400 + 1)
    expect(parseUptime("03:04:05")).toBe(3 * 3600 + 4 * 60 + 5)
    expect(parseUptime("")).toBeNull()
    expect(parseUptime("ayer")).toBeNull()
  })

  it("reads the resource line; a board without sensors (CHR) has no temperature or voltage", () => {
    expect(parseHw(["r", "12", "100", "1000", "60", "128", "1d00:00:10", "", ""])).toEqual({ cpu: 12, memUsed: 900, memTotal: 1000, hddUsed: 68, hddTotal: 128, uptime: 86410, temp: null, volt: null })
    expect(parseHw(["r", "5", "10", "20", "1", "2", "10s", "47", "24.1"])).toMatchObject({ temp: 47, volt: 24.1 })
    expect(parseHw(["r", "x", "10", "20"])).toBeNull()
    // CPU is a percentage; free above total is nonsense.
    expect(parseHw(["r", "150", "10", "20", "1", "2", "10s", "", ""])).toBeNull()
    expect(parseHw(["r", "5", "30", "20", "1", "2", "10s", "", ""])).toBeNull()
  })

  it("parses r, i and w lines in a report", () => {
    const r = parseReport("r;7;500;1000;10;20;5m;;\ni;ether1;100;200;true\ni;wg-gigafazt;5;6;false\ni;mal nombre;1;1;true\nw;1m30s")
    expect(r.hw).toMatchObject({ cpu: 7, memUsed: 500, uptime: 300 })
    expect(r.ifaces).toEqual([
      { name: "ether1", rx: 100, tx: 200, running: true },
      { name: "wg-gigafazt", rx: 5, tx: 6, running: false },
    ])
    expect(r.handshake).toBe("1m30s")
    const many = Array.from({ length: 30 }, (_, i) => `i;ether${i};1;1;true`).join("\n")
    expect(parseReport(many).ifaces).toHaveLength(MAX_IFACES)
    expect(parseReport("s;ana;200M;false;1;1;1").hw).toBeNull()
  })

  it("the agent sends hardware lines, also in a report rebuilt without traffic", () => {
    const s = agentScript({ url: "https://x/api/routers/agente", routerId: "r1", key: "k" })
    expect(s).toContain("/system resource get cpu-load")
    expect(s).toContain("immediate-gw")
    expect(s).toContain('"r;"')
    // The >60 KB rebuild keeps $xl.
    expect(s).toMatch(/:set out \(\$wdDone \. \$gl \. \$hl \. \$xl\)/)
    expect(s).not.toContain(":parse")
  })
})

describe("WireGuard dashboard: interface counters", () => {
  it("counts the growth since the last report", () => expect(ifDelta({ rx: 100, tx: 50 }, { rx: 160, tx: 80 })).toEqual({ rx: 60, tx: 30 }))
  it("a reset counter (reboot) counts what it has now, never negative", () => expect(ifDelta({ rx: 1000, tx: 1000 }, { rx: 40, tx: 2000 })).toEqual({ rx: 40, tx: 1000 }))
  it("the first sighting counts nothing", () => expect(ifDelta(undefined, { rx: 9e12, tx: 9e12 })).toEqual({ rx: 0, tx: 0 }))
})

describe("WireGuard dashboard: ranges", () => {
  it("24 h and 7 days read 5-minute rows; 30 days and 6 months hourly", () => {
    expect(rollRange("24h")).toEqual({ hours: 24, hourly: false })
    expect(rollRange("7d")).toEqual({ hours: 168, hourly: false })
    expect(rollRange("30d")).toEqual({ hours: 720, hourly: true })
    expect(rollRange("6m")).toEqual({ hours: 183 * 24, hourly: true })
  })
})
