/**
 * The client search in the /interno menu (owner, 2026-12-05: clients only, in the menu bar of every page): every word
 * typed must appear in the client's name, place (building, tower, apartment), phones, email, PPPoE users, RFC or
 * contacts; accents and case don't matter, and a number also matches phones written with spaces or dashes.
 */
import { clientStatus, pppoeUsers, type Client } from "./model"

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
const digits = (s: string) => s.replace(/\D/g, "")

/** The text a client is found by (built once per client list). */
function haystack(c: Client): { text: string; nums: string } {
  const phones = [c.phone, c.whatsapp, ...c.contacts.map((x) => x.phone)]
  const text = [c.name, c.building, c.tower, c.apartment, c.email, c.fiscal.rfc, c.fiscal.name, ...pppoeUsers(c), ...c.contacts.map((x) => `${x.name} ${x.email}`), ...phones].join(" ")
  return { text: fold(text), nums: phones.map(digits).join(" ") }
}

const cache = new WeakMap<Client[], { c: Client; h: { text: string; nums: string } }[]>()

/** Up to `max` matches: whole-name starts first, then active clients, then by name. */
export function searchClients(all: Client[], query: string, max = 8): Client[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  let index = cache.get(all)
  if (!index) cache.set(all, (index = all.map((c) => ({ c, h: haystack(c) }))))
  const hits = index.filter(({ h }) =>
    words.every((w) => {
      const n = digits(w)
      // A word of 4+ digits also matches a phone however it was written ("55 1234-5678").
      return h.text.includes(w) || (n.length >= 4 && n.length === w.replace(/[\s()+-]/g, "").length && h.nums.includes(n))
    })
  )
  const first = words[0]
  const score = (c: Client) => (fold(c.name).startsWith(first) ? 0 : 2) + (clientStatus(c) === "activo" ? 0 : 1)
  return hits
    .map((x) => x.c)
    .sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name, "es"))
    .slice(0, max)
}
