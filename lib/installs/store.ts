/** Installation jobs, saved in this browser and synced through the database. */
import { createListStore } from "../sync/list-store"
import { decodeInstallation } from "./model"

export const installsStore = createListStore("gigafazt-instalaciones", "instalaciones", decodeInstallation)
