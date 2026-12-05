import { describe, expect, it } from "vitest"
import { decodeClient } from "../clients/model"
import { decodeSite } from "../sites/model"
import { newSurvey } from "../survey/model"
import { buildingStage, decodeOpportunity, decodeProspect, dueFollowUps, newOpportunity, newProspect, pipelineValue } from "./model"

const survey = (over: Record<string, unknown> = {}) => ({ ...newSurvey(), id: "sv1", ...over })
const site = decodeSite({ id: "site-1", name: "Torre", createdAt: "", updatedAt: "" })!
const active = decodeClient({ id: "11111111-1111-4111-8111-111111111111", kind: "residencial", name: "A", siteId: "site-1", services: [{ id: "s", plan: "500M", monthly: 496, start: "2026-01-01", status: "activo" }], createdAt: "", updatedAt: "" })!

describe("ventas: building stage moves by itself", () => {
  it("prospecto → levantamiento → propuesta → acuerdo → despliegue → activo; perdido by hand", () => {
    const p = newProspect({ name: "Torre Sol" })
    expect(buildingStage(p, [], [], [])).toBe("prospecto")
    const s1 = survey()
    expect(buildingStage({ ...p, surveyId: "sv1" }, [s1], [], [])).toBe("levantamiento")
    expect(buildingStage({ ...p, surveyId: "sv1", proposalAt: "2026-12-01T10:00:00Z" }, [s1], [], [])).toBe("propuesta")
    const agreed = survey({ permits: { ...s1.permits, agreement: "si" } })
    expect(buildingStage({ ...p, surveyId: "sv1" }, [agreed], [], [])).toBe("acuerdo")
    const converted = survey({ siteId: "site-1" })
    expect(buildingStage({ ...p, surveyId: "sv1" }, [converted], [site], [])).toBe("despliegue")
    expect(buildingStage({ ...p, surveyId: "sv1" }, [converted], [site], [active])).toBe("activo")
    expect(buildingStage({ ...p, siteId: "site-1" }, [], [site], [active])).toBe("activo")
    expect(buildingStage({ ...p, siteId: "site-1", lost: true }, [], [site], [active])).toBe("perdido")
  })
})

describe("ventas: records", () => {
  it("decode keeps sane fields", () => {
    expect(decodeProspect({ id: "x", name: "Torre", apartments: -3, followUp: "mañana", surveyId: "../a" })).toMatchObject({ name: "Torre", apartments: null, followUp: "", surveyId: "" })
    expect(decodeOpportunity({ id: "y", company: "ACME", stage: "cerrado", need: "internet", monthly: 4999.999, source: "web" })).toMatchObject({ stage: "nuevo", monthly: 5000, source: "web" })
    expect(decodeOpportunity(null)).toBeNull()
  })
  it("follow-ups due and the open pipeline's value", () => {
    const ps = [newProspect({ followUp: "2026-12-04" }), newProspect({ followUp: "2026-12-09" }), newProspect({ followUp: "2026-12-01", lost: true })]
    const os = [newOpportunity({ followUp: "2026-12-05", monthly: 2000 }), newOpportunity({ followUp: "2026-12-01", stage: "ganado", monthly: 9000 }), newOpportunity({ oneTime: 50000, stage: "negociacion" })]
    const due = dueFollowUps(ps, os, "2026-12-05", (p) => buildingStage(p, [], [], []))
    expect(due.prospects.length).toBe(1)
    expect(due.opps.length).toBe(1)
    expect(pipelineValue(os)).toEqual({ monthly: 2000, oneTime: 50000 })
  })
})

describe("ventas: /empresas briefs", async () => {
  const { briefOpportunity, WEB_NEEDS } = await import("./brief")
  const { BRIEF_NEEDS } = await import("../brief")
  it("the same needs as the brief; internet, project or both; junk refused", () => {
    expect([...WEB_NEEDS]).toEqual([...BRIEF_NEEDS])
    expect(briefOpportunity({ needs: ["internet"], summary: "Hola", company: "ACME" })).toMatchObject({ need: "internet", company: "ACME", stage: "nuevo", source: "web" })
    expect(briefOpportunity({ needs: ["wifi", "cabling"], summary: "x" })?.need).toBe("proyecto")
    expect(briefOpportunity({ needs: ["internet", "wifi"], summary: "x\u0007y" })).toMatchObject({ need: "ambos", detail: "xy" })
    expect(briefOpportunity({ needs: ["hack"], summary: "x" })).toBeNull()
    expect(briefOpportunity({ needs: ["wifi"], summary: "" })).toBeNull()
    expect(briefOpportunity({ needs: ["wifi"], summary: "x", company: 5 })).toBeNull()
  })
})
