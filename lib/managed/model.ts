/**
 * Redes administradas (owner, 2026-12-05): client networks GigaFazt manages for a fee. The client owns the switches,
 * access points and controllers; GigaFazt supplies the internet (1–2 carriers it hires) through its own MikroTik, the
 * site's edge router, and monitors, configures and improves the rest. Internal only: the client never sees it.
 *
 * Synced like the other records (kind "administradas"). No password ever lives here: logins are sealed on the server
 * (lib/managed/secrets-server.ts) under the id of the device, carrier or Wi-Fi entry they belong to. `decodeManagedSite`
 * reads stored or synced values field by field and never throws.
 */
import { newId } from "../survey/id"
import type { SiteContact } from "../sites/model"

/** What GigaFazt manages (owner): nothing else (no cameras, NVR, biometrics or access control). */
export const DEVICE_KINDS = ["modem", "router", "switch", "ap", "controlador"] as const
export type DeviceKind = (typeof DEVICE_KINDS)[number]
export const ACCESS_KINDS = ["https", "http", "ssh", "telnet", "winbox", "app", "consola"] as const
export type AccessKind = (typeof ACCESS_KINDS)[number]
export const SITE_STATUSES = ["activa", "pausada", "terminada"] as const
export type SiteStatus = (typeof SITE_STATUSES)[number]
export const DEVICE_STATUSES = ["activo", "retirado"] as const
export const CARRIER_ROLES = ["principal", "respaldo"] as const
export const WIFI_BANDS = ["2.4", "5", "6"] as const
export type WifiBand = (typeof WIFI_BANDS)[number]
export const WIFI_SECURITY = ["wpa2", "wpa3", "wpa2-wpa3", "abierta", "portal"] as const
export const PRIORITIES = ["alta", "media", "baja"] as const
export const IMPROVEMENT_STATUSES = ["propuesta", "aprobada", "hecha", "descartada"] as const
/** Devices the edge router pings each report (lib/managed/monitor.ts). */
export const MAX_TARGETS = 128
/** What a site's record keeps (decodeManagedSite): the sheet stops offering "Agregar" there, so nothing is dropped. */
export const MAX_DEVICES = 300
export const MAX_LANS = 40
export const MAX_WIFIS = 40

/** How a device is reached (not `Access`: that name is the roles' type). */
export type DeviceAccess = { kind: AccessKind; port: number | null; account: string }

export type ManagedCarrier = {
  id: string
  /** From Proveedores ("" = typed: `name` says who). */
  providerId: string
  name: string
  account: string
  supportPhone: string
  downMbps: number | null
  upMbps: number | null
  /** Public IP, or how it arrives (NAT / CGNAT / DHCP). */
  ip: string
  /** What GigaFazt pays for it each month, MXN with IVA. */
  monthly: number | null
  role: (typeof CARRIER_ROLES)[number]
  /** The carrier's modem/ONT in the inventory ("" = not set). */
  modemDeviceId: string
  notes: string
}

export type Lan = {
  id: string
  name: string
  vlan: number | null
  /** The real subnet, CIDR (e.g. 192.168.1.0/24). */
  subnet: string
  gateway: string
  /** Who serves DHCP on it ("" = not set). */
  dhcpDeviceId: string
  /** The edge router's own address on it. */
  routerIp: string
  /** Masquerade toward it: only for LANs whose devices don't use the edge router as gateway. */
  masquerade: boolean
  /** First /24 slot of the site's translated block (lib/managed/translate.ts; null = not given yet). */
  slot: number | null
  notes: string
}

export type Wifi = { id: string; ssid: string; bands: WifiBand[]; lanId: string; security: (typeof WIFI_SECURITY)[number]; deviceIds: string[]; notes: string }

export type Device = {
  id: string
  kind: DeviceKind
  brand: string
  model: string
  serial: string
  mac: string
  firmware: string
  /** Where it is (room, floor, rack). */
  location: string
  ip: string
  lanId: string
  access: DeviceAccess[]
  uplinkDeviceId: string
  uplinkPort: string
  poeDeviceId: string
  poePort: string
  warrantyEnd: string
  /** Pinged by the edge router. */
  monitor: boolean
  status: (typeof DEVICE_STATUSES)[number]
  notes: string
}

export type ChangeFile = { id: string; name: string; size: number; mime: string; at: string; by: string }
export type Change = { id: string; date: string; by: string; deviceIds: string[]; what: string; why: string; before: string; after: string; files: ChangeFile[] }
export type Improvement = {
  id: string
  title: string
  why: string
  deviceIds: string[]
  priority: (typeof PRIORITIES)[number]
  status: (typeof IMPROVEMENT_STATUSES)[number]
  doneDate: string
  /** The change-log entry that did it ("" = none). */
  changeId: string
}

export type ManagedSite = {
  id: string
  name: string
  /** The owner, from Clientes (Empresa or Administración; "" = not set). */
  ownerClientId: string
  address: string
  municipality: string
  state: string
  lat: number | null
  lng: number | null
  contacts: SiteContact[]
  accessHours: string
  accessRules: string
  keys: string
  /** What was agreed, in words (the charges themselves are in Cuentas por cobrar). */
  feeNote: string
  start: string
  status: SiteStatus
  /** Team alerts on (off while installing). */
  alerts: boolean
  carriers: ManagedCarrier[]
  lans: Lan[]
  wifis: Wifi[]
  devices: Device[]
  /** Found on the network and marked "No administrado" (cameras, PCs…): never listed again. */
  ignoredMacs: string[]
  changes: Change[]
  improvements: Improvement[]
  notes: string
  createdAt: string
  updatedAt: string
}

export const newDevice = (kind: DeviceKind, p: Partial<Device> = {}): Device => ({
  id: newId(),
  kind,
  brand: "",
  model: "",
  serial: "",
  mac: "",
  firmware: "",
  location: "",
  ip: "",
  lanId: "",
  access: [],
  uplinkDeviceId: "",
  uplinkPort: "",
  poeDeviceId: "",
  poePort: "",
  warrantyEnd: "",
  monitor: true,
  status: "activo",
  notes: "",
  ...p,
})
export const newLan = (p: Partial<Lan> = {}): Lan => ({ id: newId(), name: "", vlan: null, subnet: "", gateway: "", dhcpDeviceId: "", routerIp: "", masquerade: false, slot: null, notes: "", ...p })
export const newWifi = (p: Partial<Wifi> = {}): Wifi => ({ id: newId(), ssid: "", bands: [], lanId: "", security: "wpa2", deviceIds: [], notes: "", ...p })
export const newCarrier = (p: Partial<ManagedCarrier> = {}): ManagedCarrier => ({ id: newId(), providerId: "", name: "", account: "", supportPhone: "", downMbps: null, upMbps: null, ip: "", monthly: null, role: "principal", modemDeviceId: "", notes: "", ...p })
export const newChange = (p: Partial<Change> = {}): Change => ({ id: newId(), date: "", by: "", deviceIds: [], what: "", why: "", before: "", after: "", files: [], ...p })
export const newImprovement = (p: Partial<Improvement> = {}): Improvement => ({ id: newId(), title: "", why: "", deviceIds: [], priority: "media", status: "propuesta", doneDate: "", changeId: "", ...p })

export function newManagedSite(p: Partial<ManagedSite> = {}): ManagedSite {
  const now = new Date().toISOString()
  return {
    id: newId(),
    name: "",
    ownerClientId: "",
    address: "",
    municipality: "",
    state: "",
    lat: null,
    lng: null,
    contacts: [],
    accessHours: "",
    accessRules: "",
    keys: "",
    feeNote: "",
    start: "",
    status: "activa",
    alerts: true,
    carriers: [],
    lans: [],
    wifis: [],
    devices: [],
    ignoredMacs: [],
    changes: [],
    improvements: [],
    notes: "",
    createdAt: now,
    updatedAt: now,
    ...p,
  }
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v)
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "")
const num = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null)
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "")
const iso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 30) : new Date().toISOString())
const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => ((list as readonly unknown[]).includes(v) ? (v as T) : fallback)
const ID = /^[\w-]{6,64}$/
const idOf = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : newId())
const ref = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : "")
const refs = (v: unknown, max: number) => (Array.isArray(v) ? [...new Set(v.slice(0, max).map(ref).filter(Boolean))] : [])
const list = <T>(x: unknown, f: (y: Obj) => T | null, max: number): T[] => (Array.isArray(x) ? x.slice(0, max).filter(isObj).map(f).filter((y): y is T => y !== null) : [])

/** "AA:BB:CC:DD:EE:FF" from any common spelling ("aa-bb-…", "aabb.ccdd.eeff"); "" when it isn't one. */
export function normalizeMac(s: string): string {
  const hex = s.replace(/[\s:.-]/g, "").toUpperCase()
  return /^[0-9A-F]{12}$/.test(hex) ? hex.match(/../g)!.join(":") : ""
}

/** A dotted IPv4 address with every part 0–255. */
export const isIpv4 = (s: string) => /^(\d{1,3})(\.\d{1,3}){3}$/.test(s) && s.split(".").every((x) => Number(x) <= 255)

const decodeContact = (v: Obj): SiteContact => ({ id: idOf(v.id), name: str(v.name, 200), role: str(v.role, 80), phone: str(v.phone, 40), email: str(v.email, 200) })
const decodeCarrier = (v: Obj): ManagedCarrier => ({
  id: idOf(v.id),
  providerId: ref(v.providerId),
  name: str(v.name, 120),
  account: str(v.account, 80),
  supportPhone: str(v.supportPhone, 40),
  downMbps: num(v.downMbps, 0, 1e6),
  upMbps: num(v.upMbps, 0, 1e6),
  ip: str(v.ip, 60),
  monthly: num(v.monthly, 0, 1e7),
  role: oneOf(CARRIER_ROLES, v.role, "principal"),
  modemDeviceId: ref(v.modemDeviceId),
  notes: str(v.notes, 2000),
})
const decodeLan = (v: Obj): Lan => ({
  id: idOf(v.id),
  name: str(v.name, 80),
  vlan: num(v.vlan, 1, 4094),
  subnet: str(v.subnet, 40).trim(),
  gateway: str(v.gateway, 40).trim(),
  dhcpDeviceId: ref(v.dhcpDeviceId),
  routerIp: str(v.routerIp, 40).trim(),
  masquerade: v.masquerade === true,
  slot: num(v.slot, 0, 15),
  notes: str(v.notes, 2000),
})
const decodeWifi = (v: Obj): Wifi => ({
  id: idOf(v.id),
  ssid: str(v.ssid, 64),
  bands: Array.isArray(v.bands) ? WIFI_BANDS.filter((b) => (v.bands as unknown[]).includes(b)) : [],
  lanId: ref(v.lanId),
  security: oneOf(WIFI_SECURITY, v.security, "wpa2"),
  deviceIds: refs(v.deviceIds, 300),
  notes: str(v.notes, 2000),
})
const decodeAccess = (v: Obj): DeviceAccess | null =>
  (ACCESS_KINDS as readonly unknown[]).includes(v.kind) ? { kind: v.kind as AccessKind, port: num(v.port, 1, 65535), account: str(v.account, 120) } : null
const decodeDevice = (v: Obj): Device | null =>
  (DEVICE_KINDS as readonly unknown[]).includes(v.kind)
    ? {
        id: idOf(v.id),
        kind: v.kind as DeviceKind,
        brand: str(v.brand, 60),
        model: str(v.model, 80),
        serial: str(v.serial, 60).toUpperCase(),
        mac: normalizeMac(str(v.mac, 40)),
        firmware: str(v.firmware, 60),
        location: str(v.location, 200),
        ip: str(v.ip, 40).trim(),
        lanId: ref(v.lanId),
        access: list(v.access, decodeAccess, 8),
        uplinkDeviceId: ref(v.uplinkDeviceId),
        uplinkPort: str(v.uplinkPort, 40),
        poeDeviceId: ref(v.poeDeviceId),
        poePort: str(v.poePort, 40),
        warrantyEnd: date(v.warrantyEnd),
        monitor: v.monitor !== false,
        status: oneOf(DEVICE_STATUSES, v.status, "activo"),
        notes: str(v.notes, 2000),
      }
    : null
const decodeFile = (v: Obj): ChangeFile | null =>
  ref(v.id) ? { id: ref(v.id), name: str(v.name, 160), size: num(v.size, 0, 1e9) ?? 0, mime: str(v.mime, 60), at: str(v.at, 30), by: str(v.by, 80) } : null
const decodeChange = (v: Obj): Change => ({
  id: idOf(v.id),
  date: date(v.date),
  by: str(v.by, 80),
  deviceIds: refs(v.deviceIds, 300),
  what: str(v.what, 1000),
  why: str(v.why, 500),
  before: str(v.before, 500),
  after: str(v.after, 500),
  files: list(v.files, decodeFile, 20),
})
const decodeImprovement = (v: Obj): Improvement => ({
  id: idOf(v.id),
  title: str(v.title, 200),
  why: str(v.why, 2000),
  deviceIds: refs(v.deviceIds, 300),
  priority: oneOf(PRIORITIES, v.priority, "media"),
  status: oneOf(IMPROVEMENT_STATUSES, v.status, "propuesta"),
  doneDate: date(v.doneDate),
  changeId: ref(v.changeId),
})

export function decodeManagedSite(v: unknown): ManagedSite | null {
  if (!isObj(v)) return null
  return {
    id: idOf(v.id),
    name: str(v.name, 200),
    ownerClientId: ref(v.ownerClientId),
    address: str(v.address, 300),
    municipality: str(v.municipality, 120),
    state: str(v.state, 120),
    lat: num(v.lat, -90, 90),
    lng: num(v.lng, -180, 180),
    contacts: list(v.contacts, decodeContact, 30),
    accessHours: str(v.accessHours, 300),
    accessRules: str(v.accessRules, 2000),
    keys: str(v.keys, 500),
    feeNote: str(v.feeNote, 500),
    start: date(v.start),
    status: oneOf(SITE_STATUSES, v.status, "activa"),
    alerts: v.alerts !== false,
    carriers: list(v.carriers, decodeCarrier, 4),
    lans: list(v.lans, decodeLan, MAX_LANS),
    wifis: list(v.wifis, decodeWifi, MAX_WIFIS),
    devices: list(v.devices, decodeDevice, MAX_DEVICES),
    ignoredMacs: Array.isArray(v.ignoredMacs) ? [...new Set(v.ignoredMacs.slice(0, 2000).map((m) => normalizeMac(str(m, 40))).filter(Boolean))] : [],
    // One synced record per site (sync bodies stop at 2 MB): the newest 500 changes, short texts; long configuration
    // goes in a file on the change (review 2026-12-05).
    changes: list(v.changes, decodeChange, 500),
    improvements: list(v.improvements, decodeImprovement, 500),
    notes: str(v.notes, 4000),
    createdAt: iso(v.createdAt),
    updatedAt: iso(v.updatedAt),
  }
}

export const managedLabel = (s: Pick<ManagedSite, "name" | "address">) => s.name.trim() || s.address.trim() || "Red sin nombre"

/** The devices the edge router pings: active, monitoring on, a valid IPv4, one per address, at most MAX_TARGETS. */
export function monitorTargets(s: ManagedSite): { deviceId: string; ip: string }[] {
  const seen = new Set<string>()
  const out: { deviceId: string; ip: string }[] = []
  for (const d of s.devices) {
    if (d.status !== "activo" || !d.monitor || !isIpv4(d.ip) || seen.has(d.ip)) continue
    seen.add(d.ip)
    out.push({ deviceId: d.id, ip: d.ip })
    if (out.length === MAX_TARGETS) break
  }
  return out
}
