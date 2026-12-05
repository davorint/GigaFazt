/** Órdenes de compra on this phone (lib/sync/local-db.ts), synced as kind "ordenes". */
import { createListStore } from "../sync/list-store"
import { decodeOrder } from "./model"

export const ordersStore = createListStore("gigafazt-ordenes", "ordenes", decodeOrder)
