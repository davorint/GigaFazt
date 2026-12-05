import { describe, expect, it } from "vitest"
import { decodeClient, type Client } from "./model"
import { searchClients } from "./search"

const mk = (id: string, over: Record<string, unknown>): Client =>
  decodeClient({ id, kind: "residencial", name: "", services: [{ id: `s${id}`, plan: "500M", monthly: 496, start: "2026-01-01", status: "activo", type: "internet" }], createdAt: "", updatedAt: "", ...over })!
const all = [
  mk("11111111-1111-4111-8111-111111111111", { name: "José Pérez", building: "Torres Norte", tower: "A", apartment: "302", whatsapp: "55 1234-5678" }),
  mk("22222222-2222-4222-8222-222222222222", { name: "Ana López", building: "Lomas", apartment: "101", email: "ana@ejemplo.mx", services: [{ id: "s2", plan: "1G", monthly: 596, start: "2026-01-01", status: "activo", type: "internet", pppoeUser: "lomas-101" }] }),
  mk("33333333-3333-4333-8333-333333333333", { name: "Pedro Pérez", building: "Lomas", apartment: "302", fiscal: { rfc: "PEPP800101AB1" } }),
]

describe("client search", () => {
  it("every word, accents and case ignored, across name, place, contact, PPPoE and RFC", () => {
    expect(searchClients(all, "jose").map((c) => c.name)).toEqual(["José Pérez"])
    expect(searchClients(all, "perez 302").map((c) => c.name)).toEqual(["José Pérez", "Pedro Pérez"])
    expect(searchClients(all, "lomas 302").map((c) => c.name)).toEqual(["Pedro Pérez"])
    expect(searchClients(all, "lomas-101").map((c) => c.name)).toEqual(["Ana López"])
    expect(searchClients(all, "ana@ejemplo").map((c) => c.name)).toEqual(["Ana López"])
    expect(searchClients(all, "pepp800101").map((c) => c.name)).toEqual(["Pedro Pérez"])
    expect(searchClients(all, "  ")).toEqual([])
  })
  it("a phone however it was written; names starting with the word first", () => {
    expect(searchClients(all, "5512345678").map((c) => c.name)).toEqual(["José Pérez"])
    expect(searchClients(all, "1234-5678").map((c) => c.name)).toEqual(["José Pérez"])
    expect(searchClients(all, "pe").map((c) => c.name)).toEqual(["Pedro Pérez", "Ana López", "José Pérez"])
  })
})

describe("referrals", () => {
  it("keeps who recommended a client, never the client itself", () => {
    expect(mk("44444444-4444-4444-8444-444444444444", { referredBy: "11111111-1111-4111-8111-111111111111" }).referredBy).toBe("11111111-1111-4111-8111-111111111111")
    expect(mk("44444444-4444-4444-8444-444444444444", { referredBy: "44444444-4444-4444-8444-444444444444" }).referredBy).toBe("")
    expect(mk("44444444-4444-4444-8444-444444444444", { referredBy: "<script>" }).referredBy).toBe("")
  })
})
