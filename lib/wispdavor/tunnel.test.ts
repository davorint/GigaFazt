import { describe, expect, it } from "vitest"
import { decodeSettings, forwardPorts, nextNumber, peerIp, routerScript, routerosServerScript, serverScript, validKey, vpsScript } from "./tunnel"

const KEY = "yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk="
const KEY2 = "xTIBA5rboUvnH4htodjb6e697QjLERt1NAB4mZqp8Dg="

describe("Phase 11: tunnel", () => {
  it("keys, hosts, addresses and ports", () => {
    expect(validKey(KEY)).toBe(true)
    expect(validKey("abc=")).toBe(false)
    expect(decodeSettings({ host: "Tunel.GigaFazt.com", publicKey: KEY, port: 51820 })).toEqual({ host: "tunel.gigafazt.com", publicKey: KEY, port: 51820, server: "linux" })
    expect(decodeSettings({ host: "no host", publicKey: "x" })).toEqual({ host: "", publicKey: "", port: 51820, server: "linux" })
    expect(decodeSettings({ server: "routeros" }).server).toBe("routeros")
    expect(decodeSettings({ server: "windows" }).server).toBe("linux")
    expect(peerIp(1)).toBe("10.77.0.2")
    expect(forwardPorts(3)).toEqual({ rest: 20006, api: 20007 })
    expect(nextNumber([1, 2, 4])).toBe(3)
  })
  it("the router's script: its interface, the server as peer, its address, a firewall rule only for the server", () => {
    const s = routerScript({ host: "tunel.gigafazt.com", publicKey: KEY, port: 51820, server: "linux" as const }, { n: 2, name: "Torre A" }, { rest: 443, api: 8729 })
    expect(s).toContain("/interface wireguard add name=wg-gigafazt listen-port=13231")
    expect(s).toContain(`public-key="${KEY}" endpoint-address=tunel.gigafazt.com endpoint-port=51820 allowed-address=10.77.0.1/32 persistent-keepalive=25s`)
    expect(s).toContain("/ip address add address=10.77.0.3/24 interface=wg-gigafazt")
    expect(s).toContain("src-address=10.77.0.1 protocol=tcp dst-port=443,8729 action=accept place-before=0")
    expect(s.split("\n").at(-1)).toBe(":put [/interface wireguard get [find name=wg-gigafazt] public-key]")
  })
  it("the server's script: only routers with a key are peers; each gets its two ports; no private key in it", () => {
    const v = vpsScript({ host: "tunel.gigafazt.com", publicKey: KEY, port: 51820, server: "linux" as const }, [
      { routerId: "a", name: "Torre A", n: 1, publicKey: KEY2, restPort: 443, apiPort: 8729 },
      { routerId: "b", name: "Torre B", n: 2, publicKey: "", restPort: 8443, apiPort: 8729 },
    ])
    expect(v).toContain(`PublicKey = ${KEY2}\nAllowedIPs = 10.77.0.2/32`)
    expect(v.match(/\[Peer\]/g)).toHaveLength(1)
    expect(v).toContain("tcp dport 20002 dnat to 10.77.0.2:443")
    expect(v).toContain("tcp dport 20004 dnat to 10.77.0.3:8443")
    expect(v).not.toContain("flush ruleset")
    expect(v).not.toMatch(/PrivateKey\s*=/)
  })
  it("the server's script on RouterOS (CHR): peers with a key, dst-nat per router, re-pastable, prints its key", () => {
    const st = { host: "144.202.3.46", publicKey: KEY, port: 51820, server: "routeros" as const }
    const peers = [
      { routerId: "a", name: 'Casa "lab"', n: 1, publicKey: KEY2, restPort: 443, apiPort: 8729 },
      { routerId: "b", name: "Torre B", n: 2, publicKey: "", restPort: 8443, apiPort: 8729 },
    ]
    const v = routerosServerScript(st, peers)
    expect(serverScript(st, peers)).toBe(v)
    expect(v).toContain(`/interface wireguard peers add interface=wg-gigafazt public-key="${KEY2}" allowed-address=10.77.0.2/32 comment="WispDavor: Casa lab"`)
    expect(v.match(/peers add/g)).toHaveLength(1)
    expect(v).toContain("dst-port=20002 action=dst-nat to-addresses=10.77.0.2 to-ports=443")
    expect(v).toContain("dst-port=20003 action=dst-nat to-addresses=10.77.0.2 to-ports=8729")
    expect(v).not.toContain("10.77.0.3")
    // Re-pasting removes only what WispDavor made.
    expect(v).toContain('/ip firewall nat remove [find where comment~"^WispDavor tunel"]')
    expect(v).toContain("/ip address add address=10.77.0.1/24 interface=wg-gigafazt")
    expect(v.split("\n").at(-1)).toBe(":put [/interface wireguard get [find name=wg-gigafazt] public-key]")
    expect(v).not.toContain("private-key")
  })
})
