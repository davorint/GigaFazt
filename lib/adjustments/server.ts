/** Ajustes as the database has them, for balances computed on the server (portal, WhatsApp, auto-pay, routers). */
import "server-only"
import { getPool } from "../db/client"
import { decodeAdjustment, type Adjustment } from "./model"

/** Every client's adjustments, or only these clients'. */
export async function loadAdjustments(clientIds?: string[]): Promise<Adjustment[]> {
  if (clientIds && !clientIds.length) return []
  const r = clientIds
    ? await getPool().query(`select id, data from adjustments where deleted_at is null and client_id = any($1)`, [clientIds])
    : await getPool().query(`select id, data from adjustments where deleted_at is null`)
  return (r.rows as { id: string; data: unknown }[]).map((x) => {
    const a = decodeAdjustment(x.data)
    return a ? { ...a, id: x.id } : null
  }).filter((a): a is Adjustment => a !== null)
}
