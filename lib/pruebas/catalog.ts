/**
 * Pruebas en equipo (design docs/superpowers/specs/2026-12-02-equipment-tests-design.md): every router/OLT feature built
 * from manuals and not yet run on real equipment (VERIFICAR), as a check per device role. How each is judged:
 * - "auto": the server's own evidence (a report arrived, a backup stored, a handshake);
 * - "run": the server runs it against the router with its saved access;
 * - "paste": the owner runs a command and pastes the output.
 * `write` checks change something on the device: never offered for a router serving clients ("edificio").
 * Texts live in messages/internal/pruebas.es.json (pruebas.checks.<id>); commands here are RouterOS/Huawei syntax.
 */
export type Role = "homelab" | "chr" | "edificio" | "olt"
export const ROLES: Role[] = ["homelab", "chr", "edificio", "olt"]
export const ROUTER_ROLES: Role[] = ["homelab", "chr", "edificio"]

export type Check = {
  id: string
  roles: Role[]
  how: "auto" | "run" | "paste"
  write: boolean
  /** Commands to copy, in order ({name} = the router's name). */
  commands: string[]
  /** What the pasted output is read with (lib/pruebas/parse.ts). */
  parse?: "health" | "rtt" | "board" | "onts" | "optical"
}

const R: Role[] = ["homelab", "chr", "edificio"]
const LAB: Role[] = ["homelab", "chr"]

export const CHECKS: Check[] = [
  // The agent (WispDavor → Routers): installed, reporting, its data and its actions.
  { id: "agent-report", roles: R, how: "auto", write: false, commands: ["/system scheduler print where name~\"gigafazt\"", "/system script print where name~\"gigafazt\""] },
  { id: "agent-data", roles: R, how: "auto", write: false, commands: ["/ppp active print count-only", "/ppp secret print count-only"] },
  { id: "action-roundtrip", roles: LAB, how: "run", write: true, commands: ["/ppp secret print where name~\"wdtest-\""] },
  // Hardware and interfaces the agent reports (WireGuard dashboard).
  { id: "hardware", roles: R, how: "auto", write: false, commands: ["/system resource print", "/system health print"] },
  { id: "health-names", roles: R, how: "paste", write: false, commands: ["/system health print"], parse: "health" },
  { id: "ifaces", roles: R, how: "auto", write: false, commands: ["/ip route print where dst-address=0.0.0.0/0", "/interface print stats"] },
  // Config copies.
  { id: "backup", roles: R, how: "run", write: false, commands: ["/file print where name~\"gigafazt\""] },
  // REST / API-SSL access (WispDavor → Router en vivo).
  { id: "rest-read", roles: R, how: "run", write: false, commands: ["/ip service print where name~\"www-ssl|api-ssl\"", "/user group print where name~\"gigafazt\""] },
  { id: "rest-live", roles: R, how: "run", write: false, commands: ["/interface monitor-traffic [find default-name=ether1] once"] },
  { id: "rest-write-refused", roles: R, how: "run", write: false, commands: ["/user group print detail where name~\"gigafazt\""] },
  // Network checks the agent relies on.
  { id: "flood-ping", roles: LAB, how: "paste", write: false, commands: ["/tool flood-ping 1.1.1.1 count=50"], parse: "rtt" },
  { id: "cli-pieces", roles: LAB, how: "paste", write: true, commands: ["/export hide-sensitive"] },
  // WireGuard tunnel: the CHR is the server, the homelab a client.
  { id: "tunnel-server", roles: ["chr"], how: "paste", write: true, commands: ["/interface wireguard print", "/interface wireguard peers print"] },
  { id: "tunnel-handshake", roles: ["homelab"], how: "auto", write: false, commands: ["/interface wireguard peers print detail"] },
  // Video uploads (Instalaciones) go to Cloudflare R2.
  { id: "video-r2", roles: ["homelab"], how: "auto", write: false, commands: [] },
  // The Huawei OLT (no connection: display commands, pasted).
  { id: "olt-version", roles: ["olt"], how: "paste", write: false, commands: ["enable", "display version"] },
  { id: "olt-board", roles: ["olt"], how: "paste", write: false, commands: ["enable", "display board 0"], parse: "board" },
  { id: "olt-onts", roles: ["olt"], how: "paste", write: false, commands: ["enable", "display ont info 0 all"], parse: "onts" },
  { id: "olt-optical", roles: ["olt"], how: "paste", write: false, commands: ["enable", "config", "interface gpon 0/0", "display ont optical-info 0 0"], parse: "optical" },
  { id: "olt-davorolt", roles: ["olt"], how: "paste", write: true, commands: ["enable", "config", "interface gpon 0/0", "display ont wan-info 0 0"] },
]

/** The checks for a device role (a router serving clients never gets one that writes). */
export const checksFor = (role: Role): Check[] => CHECKS.filter((c) => c.roles.includes(role) && !(role === "edificio" && c.write))

export const checkById = (id: string) => CHECKS.find((c) => c.id === id)
