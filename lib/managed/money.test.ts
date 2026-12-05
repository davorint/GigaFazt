import { describe, expect, it } from "vitest"
import { decodePayable, newPayable } from "../finance/payables"
import { decodeReceivable, newReceivable } from "../finance/receivables"
import { siteMoney } from "./money"

const pay = (date: string, amount: number) => ({ id: `p-${date}-${amount}`, date, amount, method: "transferencia", note: "" })

describe("a managed site's money", () => {
  it("counts the site's charges, collections and carrier bills per month", () => {
    const rs = [
      newReceivable({ managedSiteId: "site-aaaaaa", amount: 5000, issueDate: "2026-12-01", payments: [pay("2026-12-03", 3000), pay("2027-01-02", 2000)] as never }),
      newReceivable({ managedSiteId: "site-aaaaaa", amount: 9000, issueDate: "2026-12-01", cancelled: true, payments: [pay("2026-12-04", 9000)] as never }),
      newReceivable({ managedSiteId: "site-bbbbbb", amount: 7000, issueDate: "2026-12-01", payments: [pay("2026-12-05", 7000)] as never }),
    ]
    const ps = [newPayable({ managedSiteId: "site-aaaaaa", amount: 1200, issueDate: "2026-12-01", payments: [pay("2026-12-10", 1200)] as never }), newPayable({ managedSiteId: "", amount: 500, payments: [pay("2026-12-10", 500)] as never })]
    expect(siteMoney("site-aaaaaa", rs, ps, ["2026-12", "2027-01"])).toEqual([
      { month: "2026-12", billed: 5000, collected: 3000, carriersPaid: 1200, margin: 1800 },
      { month: "2027-01", billed: 0, collected: 2000, carriersPaid: 0, margin: 2000 },
    ])
  })

  it("keeps the site link through decode", () => {
    expect(decodeReceivable({ managedSiteId: "site-aaaaaa" })!.managedSiteId).toBe("site-aaaaaa")
    expect(decodePayable({ managedSiteId: "../x" })!.managedSiteId).toBe("")
  })
})

describe("months shown (review)", () => {
  it("counts back from Mexico City's month", async () => {
    const { lastMonths } = await import("./money")
    expect(lastMonths(3, Date.parse("2026-12-01T03:00:00Z"))).toEqual(["2026-11", "2026-10", "2026-09"])
    expect(lastMonths(2, Date.parse("2027-01-15T18:00:00Z"))).toEqual(["2027-01", "2026-12"])
  })
})
