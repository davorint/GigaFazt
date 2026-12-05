import { describe, expect, it } from "vitest"
import { actionLine, agentScript, parseReport } from "../wispdavor/routers"

describe("the agent's managed-network section", () => {
  it("reads device pings and what the router saw", () => {
    const r = parseReport(
      [
        "p;192.168.1.20;2;2;0.8",
        "p;999.1.1.1;2;0;",
        "a;aa:bb:cc:dd:ee:ff;192.168.1.20;bridge",
        "n;AA:BB:CC:00:11:22;192.168.1.2;ether2;SW-Piso1;MikroTik",
        "l;bad;1.1.1.1;x;true",
        "l;aa-bb-cc-00-11-33;192.168.1.40;ap-lobby;true",
      ].join("\n")
    )
    expect(r.pings).toEqual([{ ip: "192.168.1.20", sent: 2, received: 2, rtt: 0.8 }])
    expect(r.seen).toEqual([
      { source: "a", mac: "AA:BB:CC:DD:EE:FF", ip: "192.168.1.20", iface: "bridge", host: "", identity: "", platform: "", static: false },
      { source: "n", mac: "AA:BB:CC:00:11:22", ip: "192.168.1.2", iface: "ether2", host: "", identity: "SW-Piso1", platform: "MikroTik", static: false },
      { source: "l", mac: "AA:BB:CC:00:11:33", ip: "192.168.1.40", iface: "", host: "ap-lobby", identity: "", platform: "", static: true },
    ])
  })

  it("sends the monitoring actions as safe lines", () => {
    expect(actionLine({ id: 7, kind: "monadd", user: "192.168.1.20", arg1: "dev-abc123", arg2: "", arg3: "", arg4: "" })).toBe("7,monadd,192.168.1.20,dev-abc123")
    expect(actionLine({ id: 8, kind: "mondel", user: "192.168.1.20", arg1: "", arg2: "", arg3: "", arg4: "" })).toBe("8,mondel,192.168.1.20")
    expect(actionLine({ id: 9, kind: "discover", user: "x", arg1: "", arg2: "", arg3: "", arg4: "" })).toBe("9,discover,x")
  })

  it("adds the section only to an edge router's script", () => {
    const base = { url: "https://www.gigafazt.com/api/routers/agente", routerId: "rt-000001", key: "k".repeat(32) }
    const managed = agentScript({ ...base, managed: true })
    expect(managed).toContain("list=wd-monitor")
    expect(managed).toContain("wdDisc")
    expect(managed).toContain('$k = "monadd"')
    const plain = agentScript(base)
    expect(plain).not.toContain("wd-monitor")
    expect(plain).not.toContain("wdDisc")
  })
})

describe("discovery order (review)", () => {
  it("lists neighbors before ARP, so a cut report keeps the most useful lines", () => {
    const s = agentScript({ url: "https://x/api/routers/agente", routerId: "rt-000001", key: "k".repeat(32), managed: true })
    expect(s.indexOf('"n;"')).toBeGreaterThan(0)
    expect(s.indexOf('"n;"')).toBeLessThan(s.indexOf('"a;"'))
  })
})
