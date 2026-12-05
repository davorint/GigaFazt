/** Satisfaction ratings on the server (table `ratings`). Server only. */
import { getPool } from "@/lib/db/client"
import { clientLabel, type Client } from "@/lib/clients/model"
import { sendText } from "@/lib/reports/notify"
import { SITE_URL } from "@/lib/site"
import { LOW_STARS, type RatingRow } from "./model"

export async function hasRated(clientId: string, kind = "instalacion"): Promise<boolean> {
  return ((await getPool().query(`select 1 from ratings where client_id = $1 and kind = $2`, [clientId, kind])).rowCount ?? 0) > 0
}

/** Keeps the client's rating (the first one; a repeat is "already"); 1 or 2 stars alerts the team. */
export async function saveRating(c: Client, stars: number, comment: string, kind = "instalacion"): Promise<"saved" | "already"> {
  const r = await getPool().query(`insert into ratings (client_id, kind, stars, comment) values ($1, $2, $3, $4) on conflict (client_id, kind) do nothing returning id`, [c.id, kind, stars, comment])
  if (!r.rowCount) return "already"
  if (stars <= LOW_STARS) {
    const text = [`⭐ Calificación baja de la instalación: ${stars} de 5`, `Cliente: ${clientLabel(c)}`, comment ? `«${comment}»` : "", `Llámale para saber qué pasó: ${SITE_URL}/es/interno/admin/clientes?c=${encodeURIComponent(c.id)}`].filter(Boolean).join("\n")
    await sendText("calificacion", text, { clientId: c.id, stars }).catch(() => undefined)
  }
  return "saved"
}

/** The last year's ratings with the client's name, newest first. */
export async function listRatings(): Promise<RatingRow[]> {
  const rows = (
    await getPool().query(
      `select r.id, r.client_id, coalesce(c.data->>'name', '') as name, r.stars, r.comment, r.created_at
         from ratings r left join clients c on c.id = r.client_id
        where r.created_at > now() - interval '365 days' order by r.created_at desc limit 1000`
    )
  ).rows as { id: string; client_id: string; name: string; stars: number; comment: string; created_at: Date }[]
  return rows.map((r) => ({ id: String(r.id), clientId: r.client_id, clientName: r.name, stars: r.stars, comment: r.comment, createdAt: r.created_at.toISOString() }))
}
