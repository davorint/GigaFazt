/**
 * Admins' devices on the VPN (Redes administradas, 2026-12-05): 10.77.1.n, n from 2 to 254, never reused (a revoked
 * device keeps its number). Only the public key is kept; the private key was made in the admin's browser.
 */
import "server-only"
import { getPool } from "../db/client"
import { newId } from "../survey/id"
import { validKey } from "../wispdavor/tunnel"

export type StaffPeer = { id: string; name: string; member: string; n: number; publicKey: string; createdAt: string; createdBy: string; revoked: boolean }
type Row = { id: string; name: string; member: string; n: number; public_key: string; created_at: Date; created_by: string; revoked_at: Date | null }
const view = (r: Row): StaffPeer => ({ id: r.id, name: r.name, member: r.member, n: r.n, publicKey: r.public_key, createdAt: r.created_at.toISOString(), createdBy: r.created_by, revoked: r.revoked_at !== null })

export async function listPeers(): Promise<StaffPeer[]> {
  return ((await getPool().query(`select * from staff_peers order by n`)).rows as Row[]).map(view)
}

export async function addStaffPeer(name: string, member: string, publicKey: string, by: string): Promise<StaffPeer | "bad-key" | "full" | "taken"> {
  if (!validKey(publicKey)) return "bad-key"
  const pool = getPool()
  if ((await pool.query(`select 1 from staff_peers where public_key = $1 and revoked_at is null`, [publicKey.trim()])).rowCount) return "taken"
  const used = new Set(((await pool.query(`select n from staff_peers`)).rows as { n: number }[]).map((r) => r.n))
  const n = Array.from({ length: 253 }, (_, i) => i + 2).find((x) => !used.has(x))
  if (n === undefined) return "full"
  const row = (await pool.query(`insert into staff_peers (id, name, member, n, public_key, created_by) values ($1, $2, $3, $4, $5, $6) returning *`, [newId(), name.slice(0, 60), member.slice(0, 80), n, publicKey.trim(), by.slice(0, 80)])).rows[0] as Row
  return view(row)
}

export async function revokeStaffPeer(id: string): Promise<boolean> {
  return ((await getPool().query(`update staff_peers set revoked_at = now() where id = $1 and revoked_at is null`, [id])).rowCount ?? 0) > 0
}

/** What the server script needs: edge routers' tunnel numbers and the current staff devices. */
export async function serverExtra(): Promise<{ managed: number[]; staff: { n: number; publicKey: string; name: string }[] }> {
  const pool = getPool()
  const managed = ((await pool.query(`select t.n from router_tunnels t join routers r on r.id = t.router_id where r.managed_site_id <> ''`)).rows as { n: number }[]).map((r) => r.n)
  const staff = ((await pool.query(`select n, public_key, name from staff_peers where revoked_at is null order by n`)).rows as { n: number; public_key: string; name: string }[]).map((r) => ({ n: r.n, publicKey: r.public_key, name: r.name }))
  return { managed, staff }
}
