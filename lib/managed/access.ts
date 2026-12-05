/**
 * Reaching a managed network from a staff laptop (owner, 2026-12-05: option 1): the laptop is a WireGuard peer of the
 * owner's server (10.77.1.n) and opens 10.80.x.y; the server sends the site's block to its edge router through the
 * tunnel, and the edge router translates it (netmap) to the real LAN. Pure generators; nothing secret in them.
 */
import type { TunnelSettings } from "../wispdavor/tunnel"
import { VPS_TUNNEL_IP, WG_IFACE } from "../wispdavor/tunnel"
import { managedLabel, type ManagedSite } from "./model"
import { allocate, networkOf, translatedCidr } from "./translate"

export const STAFF_NET = "10.77.1"
export const STAFF_CIDR = `${STAFF_NET}.0/24`
export const staffIp = (n: number) => `${STAFF_NET}.${n}`
export const STAFF_ALLOWED = "10.80.0.0/12, 10.77.0.0/24"

const label = (s: string) => s.replace(/[^\w .-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40)
const filter = (rule: string) => `:if ([:len [/ip firewall filter find]] > 0) do={ /ip firewall filter add ${rule} place-before=0 } else={ /ip firewall filter add ${rule} }`

/**
 * The edge router's part (RouterOS 7), pasted after the tunnel script and again whenever a LAN changes: the server's
 * peer also accepts the staff range, replies to staff go back through the tunnel, each LAN with a slot is translated,
 * and from the tunnel only staff reach the LANs. Everything it makes carries the comment "wd-acceso" and is redone.
 */
export function accessScript(site: ManagedSite, n: number): string {
  // Slots checked again here (review 2026-12-05): two LANs never map onto the same block, whatever was stored.
  const lans = allocate(site.lans).lans.flatMap((l) => {
    const real = networkOf(l.subnet)
    const mapped = translatedCidr(n, l)
    return real && mapped ? [{ name: label(l.name || real), real, mapped, masquerade: l.masquerade }] : []
  })
  return [
    `# WispDavor: acceso del equipo a ${label(managedLabel(site))} por la VPN (RouterOS 7). Se puede volver a pegar.`,
    '/ip firewall nat remove [find where comment~"^wd-acceso"]',
    '/ip firewall filter remove [find where comment~"^wd-acceso"]',
    '/ip route remove [find where comment~"^wd-acceso"]',
    `/interface wireguard peers set [find where interface=${WG_IFACE} and comment="WispDavor"] allowed-address=${VPS_TUNNEL_IP}/32,${STAFF_CIDR}`,
    `/ip route add dst-address=${STAFF_CIDR} gateway=${WG_IFACE} comment="wd-acceso"`,
    ...lans.flatMap((l) => [
      `/ip firewall nat add chain=dstnat in-interface=${WG_IFACE} dst-address=${l.mapped} action=netmap to-addresses=${l.real} comment="wd-acceso: ${l.name}"`,
      ...(l.masquerade ? [`/ip firewall nat add chain=srcnat src-address=${STAFF_CIDR} dst-address=${l.real} action=masquerade comment="wd-acceso: ${l.name}"`] : []),
    ]),
    "# Del túnel, solo el equipo llega a las redes del sitio (las reglas se ponen arriba: la última queda primero).",
    filter(`chain=forward in-interface=${WG_IFACE} action=drop comment="wd-acceso: nada mas desde el tunel"`),
    ...lans.map((l) => filter(`chain=forward in-interface=${WG_IFACE} src-address=${STAFF_CIDR} dst-address=${l.real} action=accept comment="wd-acceso: ${l.name}"`)),
    filter(`chain=forward connection-state=established,related action=accept comment="wd-acceso: respuestas"`),
    "# El equipo administra el propio router de borde por la VPN (Winbox, SSH, web).",
    filter(`chain=input in-interface=${WG_IFACE} src-address=${STAFF_CIDR} action=accept comment="wd-acceso: el equipo al router"`),
  ].join("\n")
}

/** A staff device's WireGuard config (its private key never leaves the browser that made it). */
export function wgConfig(privateKey: string, n: number, server: TunnelSettings): string {
  return [
    "[Interface]",
    `PrivateKey = ${privateKey}`,
    `Address = ${staffIp(n)}/32`,
    "",
    "[Peer]",
    `PublicKey = ${server.publicKey}`,
    `Endpoint = ${server.host}:${server.port}`,
    `AllowedIPs = ${STAFF_ALLOWED}`,
    "PersistentKeepalive = 25",
    "",
  ].join("\n")
}
