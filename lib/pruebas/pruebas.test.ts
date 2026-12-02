import { describe, expect, it } from "vitest"
import messages from "../../messages/internal/pruebas.es.json"
import { CHECKS, checksFor } from "./catalog"
import { avgRtt, healthNames, oltBoard, ontRows, opticalRx } from "./parse"

describe("Pruebas en equipo: the checks", () => {
  it("every check has a unique id, a role, and its texts", () => {
    const ids = CHECKS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    const texts = (messages as { pruebas: { checks: Record<string, { title?: string; what?: string }> } }).pruebas.checks
    for (const c of CHECKS) {
      expect(c.roles.length).toBeGreaterThan(0)
      expect(texts[c.id]?.title, c.id).toBeTruthy()
      expect(texts[c.id]?.what, c.id).toBeTruthy()
    }
  })
  it("the live building router never gets a check that writes", () => {
    const live = checksFor("edificio")
    expect(live.length).toBeGreaterThan(0)
    expect(live.some((c) => c.write)).toBe(false)
  })
  it("the OLT gets only pasted checks (no connection to it)", () => {
    expect(checksFor("olt").every((c) => c.how === "paste")).toBe(true)
  })
})

describe("Pruebas en equipo: reading pasted output", () => {
  it("RouterOS 7 /system health print → names", () => {
    const out = `Columns: NAME, VALUE, TYPE
#  NAME         VALUE  TYPE
0  voltage      24.3   V
1  temperature  45     C
2  fan1-speed   3200   RPM`
    expect(healthNames(out)).toEqual(["voltage", "temperature", "fan1-speed"])
    expect(healthNames("")).toEqual([])
  })
  it("flood-ping → average round trip in ms, both output styles", () => {
    expect(avgRtt(`  SENT  RCVD  MIN-RTT  AVG-RTT  MAX-RTT\n   100   100  0.312ms  0.401ms  1.02ms`)).toBe(0.401)
    expect(avgRtt(`sent=100 received=100 min-rtt=1ms avg-rtt=2ms max-rtt=5ms`)).toBe(2)
    expect(avgRtt(`  SENT  RCVD  MIN-RTT  AVG-RTT  MAX-RTT\n   100   100  1ms500us  2ms250us  9ms`)).toBe(2.25)
    expect(avgRtt("timeout")).toBeNull()
  })
  it("MA5608T display board 0 → slots with boards", () => {
    const out = `  -------------------------------------------------------------------------
  SlotID  BoardName  Status          SubType0 SubType1    Online/Offline
  -------------------------------------------------------------------------
  0       H802GPBD   Normal
  1
  2       H801MCUD1  Active_normal   CPCF
  3       H801MPWC   Normal
  -------------------------------------------------------------------------`
    expect(oltBoard(out)).toEqual([
      { slot: 0, board: "H802GPBD", status: "Normal" },
      { slot: 2, board: "H801MCUD1", status: "Active_normal" },
      { slot: 3, board: "H801MPWC", status: "Normal" },
    ])
  })
  it("display ont info 0 all → port, id, serial, state", () => {
    const out = `  F/S/P   ONT         SN         Control     Run      Config   Match    Protect
          ID                     flag        state    state    state    side
  -----------------------------------------------------------------------------
  0/ 0/0    0  48575443ABCDEF01  active      online   normal   match    no
  0/ 0/1   12  48575443ABCDEF02  active      offline  initial  initial  no`
    expect(ontRows(out)).toEqual([
      { port: "0/0/0", id: 0, sn: "48575443ABCDEF01", state: "online" },
      { port: "0/0/1", id: 12, sn: "48575443ABCDEF02", state: "offline" },
    ])
  })
  it("display ont optical-info → the ONT's received light", () => {
    const out = `  ONU NNI port ID            : 0
  Module type                : GPON
  Rx optical power(dBm)      : -19.85
  Tx optical power(dBm)      : 2.31
  OLT Rx ONT optical power(dBm)  : -21.34`
    expect(opticalRx(out)).toBe(-19.85)
    expect(opticalRx("Failure: The ONT is not online")).toBeNull()
  })
})
