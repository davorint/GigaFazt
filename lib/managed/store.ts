/** Redes administradas on this phone (lib/sync/local-db.ts), synced as kind "administradas". No password is ever here. */
import { createListStore } from "../sync/list-store"
import { decodeManagedSite } from "./model"

export const managedStore = createListStore("gigafazt-administradas", "administradas", decodeManagedSite)
