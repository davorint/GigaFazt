import { describe, expect, it } from "vitest"
import { accessScript, staffIp, wgConfig } from "./access"
import { newLan, newManagedSite } from "./model"
import { routerosServerScript } from "../wispdavor/tunnel"

const site = (lans = [newLan({ name: "Oficinas", subnet: "192.168.1.0/24", slot: 0 })]) => newManagedSite({ name: "Hotel Prueba", lans })

describe("access to a managed network through the VPN", () => {
  it("netmaps each LAN with a slot into the site's block", () => {
    const s = accessScript(site([newLan({ name: "Oficinas", subnet: "192.168.1.0/24", slot: 0 }), newLan({ name: "Sin lugar", subnet: "10.0.0.0/21" })]), 3)
    expect(s).toContain("dst-address=10.80.48.0/24 action=netmap to-addresses=192.168.1.0/24")
    expect(s).not.toContain("10.0.0.0/21")
    expect(s).not.toContain("masquerade")
    expect(s).toContain("allowed-address=10.77.0.1/32,10.77.1.0/24")
    expect(s).toContain("dst-address=10.77.1.0/24 gateway=wg-gigafazt")
    expect(s).toMatch(/remove \[find where comment~"\^wd-acceso"\]/)
  })

  it("masquerades toward a LAN only when asked, from the network address", () => {
    const s = accessScript(site([newLan({ name: "Cámaras no", subnet: "192.168.5.7/24", slot: 1, masquerade: true })]), 3)
    expect(s).toContain("to-addresses=192.168.5.0/24")
    expect(s).toContain("chain=srcnat src-address=10.77.1.0/24 dst-address=192.168.5.0/24 action=masquerade")
  })

  it("lets staff in and keeps routers apart on the server", () => {
    const key = "A".repeat(43) + "="
    const s = routerosServerScript({ host: "vpn.example.com", publicKey: key, port: 51820, server: "routeros" }, [{ routerId: "r1", name: "Hotel", n: 3, publicKey: key, restPort: 443, apiPort: 8729 }], { managed: [3], staff: [{ n: 2, publicKey: key, name: "Laptop Ana" }] })
    expect(s).toContain("allowed-address=10.77.0.4/32,10.80.48.0/20")
    expect(s).toContain("allowed-address=10.77.1.2/32")
    expect(s).toContain("dst-address=10.80.0.0/12 gateway=wg-gigafazt")
    expect(s).toContain("src-address=!10.77.1.0/24 action=masquerade")
    expect(s).toMatch(/chain=forward in-interface=wg-gigafazt out-interface=wg-gigafazt action=drop/)
    const plain = routerosServerScript({ host: "vpn.example.com", publicKey: key, port: 51820, server: "routeros" }, [{ routerId: "r1", name: "Hotel", n: 3, publicKey: key, restPort: 443, apiPort: 8729 }])
    expect(plain).toContain("allowed-address=10.77.0.4/32 ")
    expect(plain).not.toContain("10.80.")
  })

  it("writes a staff device's WireGuard config", () => {
    expect(staffIp(2)).toBe("10.77.1.2")
    const c = wgConfig("PRIV", 2, { host: "vpn.example.com", publicKey: "PUB", port: 51820, server: "routeros" })
    expect(c).toContain("PrivateKey = PRIV")
    expect(c).toContain("Address = 10.77.1.2/32")
    expect(c).toContain("Endpoint = vpn.example.com:51820")
    expect(c).toContain("AllowedIPs = 10.80.0.0/12, 10.77.0.0/24")
    expect(c).toContain("PersistentKeepalive = 25")
  })
})

describe("review fixes (access)", () => {
  it("lets staff manage the edge router itself from the tunnel", () => {
    const s = accessScript(site(), 3)
    expect(s).toMatch(/chain=input in-interface=wg-gigafazt src-address=10\.77\.1\.0\/24 action=accept/)
  })

  it("keeps masquerading everything into the tunnel except staff", () => {
    const key = "A".repeat(43) + "="
    const s = routerosServerScript({ host: "vpn.example.com", publicKey: key, port: 51820, server: "routeros" }, [{ routerId: "r1", name: "Hotel", n: 3, publicKey: key, restPort: 443, apiPort: 8729 }], { managed: [3], staff: [] })
    expect(s).toContain("chain=srcnat out-interface=wg-gigafazt src-address=!10.77.1.0/24 action=masquerade")
    expect(s).not.toContain("connection-nat-state=dstnat action=masquerade")
  })
})

describe("access script guard (review)", () => {
  it("never maps two LANs onto the same slot, whatever was stored", () => {
    const s = accessScript(site([newLan({ name: "A", subnet: "192.168.1.0/24", slot: 0 }), newLan({ name: "B", subnet: "192.168.2.0/24", slot: 0 })]), 3)
    const blocks = [...s.matchAll(/dst-address=(\S+) action=netmap/g)].map((m) => m[1])
    expect(blocks).toEqual(["10.80.48.0/24", "10.80.49.0/24"])
  })
})
