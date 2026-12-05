import { describe, expect, it } from "vitest"
import { apiAllowed, areaAllowed, decodeRole, kindAllowed, kindWritable, pageAllowed } from "./roles"

const admin = { admin: true, role: "tecnico" as const }
const oficina = { admin: false, role: "oficina" as const }
const tecnico = { admin: false, role: "tecnico" as const }
const cobranza = { admin: false, role: "cobranza" as const }

describe("Phase 14: roles", () => {
  it("unknown roles fall back to oficina", () => {
    expect(decodeRole("tecnico")).toBe("tecnico")
    expect(decodeRole("root")).toBe("oficina")
  })
  it("records each role syncs", () => {
    expect(kindAllowed(admin, "payments")).toBe(true)
    expect(kindAllowed(oficina, "contratos")).toBe(true)
    // Owner 2026-12-01: a técnico only installs what admins assigned (Instalaciones and its buildings' network).
    expect(kindAllowed(tecnico, "instalaciones")).toBe(true)
    expect(kindWritable(tecnico, "sites")).toBe(true)
    for (const k of ["payments", "clients", "stock", "agenda", "reports", "notes", "porpagar"] as const) expect(kindAllowed(tecnico, k)).toBe(false)
    expect(kindAllowed(cobranza, "payments")).toBe(true)
    // Review 2026-12-01: cobranza sees deployments but doesn't change them.
    expect(kindAllowed(cobranza, "sites")).toBe(true)
    expect(kindWritable(cobranza, "sites")).toBe(false)
    expect(kindAllowed(cobranza, "stock")).toBe(false)
    expect(kindAllowed(cobranza, "porpagar")).toBe(false)
  })
  it("server areas", () => {
    expect(areaAllowed(admin, "activity")).toBe(true)
    expect(areaAllowed(oficina, "activity")).toBe(false)
    expect(areaAllowed(oficina, "backup")).toBe(true)
    expect(areaAllowed(cobranza, "whatsapp")).toBe(true)
    expect(areaAllowed(cobranza, "files")).toBe(false)
    expect(areaAllowed(tecnico, "whatsapp")).toBe(false)
  })
  it("pages, with or without the locale and in any capitalization", () => {
    // A técnico: Instalaciones, signing in and their password; not even the home page or the hubs.
    expect(pageAllowed(tecnico, "/es/interno/Instalaciones")).toBe(true)
    expect(pageAllowed(tecnico, "/interno/entrar")).toBe(true)
    for (const p of ["/es/interno", "/interno/admin", "/interno/tecnico", "/interno/materiales/compras", "/interno/admin/clientes", "/interno/software/wispdavor", "/interno/software/wispdavor/red", "/interno/admin/cuentas-por-pagar"]) expect(pageAllowed(tecnico, p)).toBe(false)
    expect(pageAllowed(cobranza, "/interno/software/wispdavor/alta")).toBe(true)
    expect(pageAllowed(cobranza, "/interno/materiales")).toBe(false)
    expect(pageAllowed(cobranza, "/interno/admin/numeros")).toBe(false)
    expect(pageAllowed(oficina, "/interno/admin/usuarios")).toBe(true)
    expect(pageAllowed(tecnico, "/interno/admin/usuarios")).toBe(true)
    expect(pageAllowed(oficina, "/interno/admin/actividad/")).toBe(false)
    expect(pageAllowed(oficina, "/interno/admin/legal/contratos")).toBe(true)
    expect(pageAllowed(admin, "/interno/admin/actividad")).toBe(true)
  })
  it("a técnico's API: Instalaciones and what it needs, nothing else", () => {
    for (const p of ["/api/interno/sync", "/api/interno/yo", "/api/interno/instalaciones/lectura", "/api/interno/instalaciones/video", "/api/interno/equipo"]) expect(apiAllowed(tecnico, p, "POST")).toBe(true)
    expect(apiAllowed(tecnico, "/api/interno/campo/abc123", "GET")).toBe(true)
    expect(apiAllowed(tecnico, "/api/interno/campo/abc123", "DELETE")).toBe(false)
    expect(apiAllowed(tecnico, "/api/interno/campo", "POST")).toBe(false)
    for (const p of ["/api/interno/routers", "/api/interno/leads", "/api/interno/monitoreo", "/api/interno/historial", "/api/interno/db"]) expect(apiAllowed(tecnico, p)).toBe(false)
    expect(apiAllowed(oficina, "/api/interno/routers")).toBe(true)
  })
})

describe("ajustes: only admins change them (owner, 2026-12-02)", () => {
  it("admins write; Oficina and Cobranza read only; técnico doesn't even read", async () => {
    const { kindAllowed, kindWritable } = await import("./roles")
    expect(kindWritable({ admin: true, role: "oficina" }, "ajustes")).toBe(true)
    expect(kindAllowed({ admin: false, role: "oficina" }, "ajustes")).toBe(true)
    expect(kindWritable({ admin: false, role: "oficina" }, "ajustes")).toBe(false)
    expect(kindAllowed({ admin: false, role: "cobranza" }, "ajustes")).toBe(true)
    expect(kindWritable({ admin: false, role: "cobranza" }, "ajustes")).toBe(false)
    expect(kindAllowed({ admin: false, role: "tecnico" }, "ajustes")).toBe(false)
  })
})

describe("ventas and órdenes de compra (2026-12-05): Oficina and admins only", () => {
  it("Cobranza and técnico neither read nor change them; their pages are closed to them", () => {
    for (const kind of ["prospectos", "oportunidades", "ordenes"] as const) {
      expect(kindWritable({ admin: false, role: "oficina" }, kind)).toBe(true)
      expect(kindAllowed({ admin: false, role: "cobranza" }, kind)).toBe(false)
      expect(kindAllowed({ admin: false, role: "tecnico" }, kind)).toBe(false)
    }
    for (const page of ["/interno/admin/ventas", "/interno/admin/ordenes", "/interno/admin/contabilidad"]) {
      expect(pageAllowed({ admin: false, role: "oficina" }, page)).toBe(true)
      expect(pageAllowed({ admin: false, role: "cobranza" }, page)).toBe(false)
      expect(pageAllowed({ admin: false, role: "tecnico" }, page)).toBe(false)
    }
    // Incidentes: Cobranza reads it (to answer a client), técnico doesn't.
    expect(pageAllowed({ admin: false, role: "cobranza" }, "/interno/software/wispdavor/incidentes")).toBe(true)
    expect(pageAllowed({ admin: false, role: "tecnico" }, "/interno/software/wispdavor/incidentes")).toBe(false)
  })
})

describe("redes administradas (2026-12-05): Oficina and admins only", () => {
  it("Cobranza and técnico neither read nor change them", () => {
    expect(kindWritable({ admin: false, role: "oficina" }, "administradas")).toBe(true)
    expect(kindAllowed({ admin: false, role: "cobranza" }, "administradas")).toBe(false)
    expect(kindAllowed({ admin: false, role: "tecnico" }, "administradas")).toBe(false)
  })
})

describe("redes administradas' server routes", () => {
  it("admins and Oficina only", async () => {
    const { areaAllowed } = await import("./roles")
    expect(areaAllowed({ admin: true, role: "cobranza" }, "managed")).toBe(true)
    expect(areaAllowed({ admin: false, role: "oficina" }, "managed")).toBe(true)
    expect(areaAllowed({ admin: false, role: "cobranza" }, "managed")).toBe(false)
    expect(areaAllowed({ admin: false, role: "tecnico" }, "managed")).toBe(false)
  })
})

describe("the Redes administradas page", () => {
  it("opens for Oficina and admins only", () => {
    expect(pageAllowed({ admin: false, role: "oficina" }, "/interno/admin/redes-administradas")).toBe(true)
    expect(pageAllowed({ admin: false, role: "cobranza" }, "/interno/admin/redes-administradas")).toBe(false)
    expect(pageAllowed({ admin: false, role: "tecnico" }, "/interno/admin/redes-administradas")).toBe(false)
  })
})
