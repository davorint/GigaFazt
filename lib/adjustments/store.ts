/** Ajustes on this phone (lib/sync/local-db.ts) and synced (kind "ajustes"); only admins' changes are accepted. */
import { createListStore } from "../sync/list-store"
import { decodeAdjustment } from "./model"

export const adjustmentsStore = createListStore("gigafazt-ajustes", "ajustes", decodeAdjustment)
