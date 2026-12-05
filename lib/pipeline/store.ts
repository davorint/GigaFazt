/** Ventas on this phone (lib/sync/local-db.ts), synced as kinds "prospectos" and "oportunidades". */
import { createListStore } from "../sync/list-store"
import { decodeOpportunity, decodeProspect } from "./model"

export const prospectsStore = createListStore("gigafazt-prospectos", "prospectos", decodeProspect)
export const opportunitiesStore = createListStore("gigafazt-oportunidades", "oportunidades", decodeOpportunity)
