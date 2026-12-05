/**
 * Storage of managed networks' logins (lib/managed/secrets.ts has the rules): sealed with ROUTER_CRED_KEY, kept forever
 * (a trigger refuses DELETE and every UPDATE except retiring a row once), revealed one at a time to admins with each
 * reveal logged. Server code only; nothing here logs a value.
 */
import "server-only"
import { getPool } from "../db/client"
import { open, seal } from "../crypto/seal-server"
import { newId } from "../survey/id"
import { slotView, type SecretInput, type SecretRow, type SlotView } from "./secrets"

const sealed = (v: string) => (v ? seal(v) : "")

/** Which logins a site has (current and retired), newest first. */
export async function listSlots(siteId: string): Promise<SlotView[]> {
  const rows = (await getPool().query(`select * from managed_secrets where site_id = $1 order by created_at desc`, [siteId])).rows as SecretRow[]
  return rows.map(slotView)
}

export async function addSecret(siteId: string, s: SecretInput, by: string, replacesId = ""): Promise<SlotView> {
  const row = (
    await getPool().query(
      `insert into managed_secrets (id, site_id, slot_id, label, user_sealed, pass_sealed, extra_sealed, replaces_id, reason, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning *`,
      [newId(), siteId, s.slotId, s.label, sealed(s.user), seal(s.pass), sealed(s.extra), replacesId, s.reason, by.slice(0, 80)]
    )
  ).rows[0] as SecretRow
  return slotView(row)
}

/** A new version of a login: the old one is retired (still revealable under History), the new one points to it. */
export async function replaceSecret(siteId: string, oldId: string, s: SecretInput, by: string): Promise<SlotView | "not-found"> {
  // One transaction with the old row locked: two admins changing it at once never leave two current versions.
  const c = await getPool().connect()
  try {
    await c.query("begin")
    const old = (await c.query(`select slot_id from managed_secrets where id = $1 and site_id = $2 and retired_at is null for update`, [oldId, siteId])).rows[0] as { slot_id: string } | undefined
    if (!old) {
      await c.query("rollback")
      return "not-found"
    }
    await c.query(`update managed_secrets set retired_at = now() where id = $1`, [oldId])
    const row = (
      await c.query(
        `insert into managed_secrets (id, site_id, slot_id, label, user_sealed, pass_sealed, extra_sealed, replaces_id, reason, created_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning *`,
        [newId(), siteId, old.slot_id, s.label, sealed(s.user), seal(s.pass), sealed(s.extra), oldId, s.reason, by.slice(0, 80)]
      )
    ).rows[0] as SecretRow
    await c.query("commit")
    return slotView(row)
  } catch (e) {
    await c.query("rollback").catch(() => undefined)
    throw e
  } finally {
    c.release()
  }
}

/** One login retired, or every current login of a removed device / carrier / Wi-Fi (`slotId`). */
export async function retireSecrets(siteId: string, p: { id?: string; slotId?: string }): Promise<number> {
  if (p.id) return (await getPool().query(`update managed_secrets set retired_at = now() where id = $1 and site_id = $2 and retired_at is null`, [p.id, siteId])).rowCount ?? 0
  if (p.slotId) return (await getPool().query(`update managed_secrets set retired_at = now() where slot_id = $1 and site_id = $2 and retired_at is null`, [p.slotId, siteId])).rowCount ?? 0
  return 0
}

/** The login in clear for an admin, after logging who asked; null when it doesn't exist or can't be opened. */
export async function revealSecret(siteId: string, id: string, member: string, ipHash: string): Promise<{ user: string; pass: string; extra: string } | null> {
  const row = (await getPool().query(`select * from managed_secrets where id = $1 and site_id = $2`, [id, siteId])).rows[0] as SecretRow | undefined
  if (!row) return null
  await getPool().query(`insert into managed_secret_views (secret_id, site_id, member, ip_hash) values ($1, $2, $3, $4)`, [id, siteId, member.slice(0, 80), ipHash])
  const pass = open(row.pass_sealed)
  if (!pass) return null
  return { user: row.user_sealed ? open(row.user_sealed) : "", pass, extra: row.extra_sealed ? open(row.extra_sealed) : "" }
}
