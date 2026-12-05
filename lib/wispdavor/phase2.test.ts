import { beforeEach, describe, expect, it, vi } from "vitest"
import { decodeClient, newClient, newService } from "../clients/model"
import { newPayment } from "../payments/model"
import { DEFAULT_CFDI, cfdiBody, fiscalIssues, paymentForm, settingsReady } from "./cfdi"
import { amountToCharge, cobranzaMethod, isAutopayDay, methodsFor } from "./online"

vi.mock("server-only", () => ({}))

const fiscal = { rfc: "XAXX010101000", name: "CLIENTE PRUEBA", regime: "616", zip: "01000", use: "S01", email: "" }
const client = (p = {}) => newClient({ id: "cli-0001", name: "Ana López", billingFrom: "2026-09", services: [newService("internet", { monthly: 396, plan: "200M", start: "2026-09-01", pppoeUser: "ana" })], fiscal, ...p })
const SETTINGS = { ...DEFAULT_CFDI, expeditionPlace: "62000", serie: "GF", productCode: "81112101" }

describe("WispDavor phase 2: online payment rules", () => {
  it("charge the debt, else a month ahead; OXXO only between 10 and 10,000", () => {
    expect(amountToCharge({ owed: 792, nextCharge: 396 })).toBe(792)
    expect(amountToCharge({ owed: 0, nextCharge: 396 })).toBe(396)
    expect(methodsFor(396)).toEqual(["card", "oxxo", "spei"])
    expect(methodsFor(12000)).toEqual(["card", "spei"])
    expect(methodsFor(0)).toEqual([])
  })
  it("auto-pay days 1, 5 and 9; Cobranza methods", () => {
    expect(["2026-12-01", "2026-12-05", "2026-12-09", "2026-12-02"].map(isAutopayDay)).toEqual([true, true, true, false])
    expect([cobranzaMethod("card"), cobranzaMethod("spei"), cobranzaMethod("oxxo"), cobranzaMethod("autopay")]).toEqual(["tarjeta", "transferencia", "efectivo", "tarjeta"])
  })
})

describe("WispDavor phase 2: CFDI", () => {
  it("splits the price with IVA into subtotal + 16 %, PUE, payment form by method", () => {
    const b = cfdiBody(client(), newPayment({ clientId: "cli-0001", date: "2026-11-02", amount: 396, method: "transferencia" }), SETTINGS)
    expect(b).toMatchObject({ Serie: "GF", CfdiType: "I", PaymentForm: "03", PaymentMethod: "PUE", ExpeditionPlace: "62000", Receiver: { Rfc: "XAXX010101000", CfdiUse: "S01", FiscalRegime: "616", TaxZipCode: "62000" } })
    expect(b.Items[0]).toMatchObject({ ProductCode: "81112101", UnitCode: "E48", Subtotal: 341.38, Total: 396, Taxes: [{ Total: 54.62, Base: 341.38, Rate: 0.16, IsRetention: false }] })
    expect(b.Items[0].Description).toBe("Servicio de internet 200M noviembre de 2026")
    expect([paymentForm({ method: "efectivo" }), paymentForm({ method: "tarjeta" }), paymentForm({ method: "tarjeta" }, "debit"), paymentForm({ method: "otro" })]).toEqual(["01", "04", "28", "99"])
  })
  it("checks the receiver and the settings; old clients get empty fiscal data", () => {
    expect(fiscalIssues(fiscal)).toEqual([])
    expect(fiscalIssues({ ...fiscal, rfc: "nope", zip: "1" })).toEqual(["rfc", "zip"])
    // Generic RFC: only the name matters (SAT fixes regime, use and postal code).
    expect(fiscalIssues({ ...fiscal, rfc: "XAXX010101000", regime: "", use: "", zip: "" })).toEqual([])
    expect(fiscalIssues({ ...fiscal, rfc: "XAXX010101000", name: "" })).toEqual(["name"])
    expect(settingsReady(DEFAULT_CFDI)).toBe(false)
    expect(settingsReady(SETTINGS)).toBe(true)
    expect(decodeClient({ id: "cli-0002", name: "x" })?.fiscal).toEqual({ rfc: "", name: "", regime: "", zip: "", use: "", email: "" })
  })
})

// ── Stripe module with Stripe and the database mocked ─────────────────────────

const created: Record<string, unknown>[] = []
const queries: { sql: string; args: unknown[] }[] = []
let onlineRow: Record<string, unknown> | null = null
let onItsWay = false
// What the auto-pay charge does (each test can make it fail) and the options it was called with.
let chargeImpl: () => Promise<unknown> = async () => ({ id: "pi_auto", status: "processing", amount_received: 0 })
const charges: Record<string, unknown>[] = []

vi.mock("stripe", () => ({
  default: class {
    customers = { create: async () => ({ id: "cus_1" }) }
    checkout = { sessions: { create: async (p: Record<string, unknown>) => (created.push(p), { id: "cs_1", url: "https://checkout.stripe.com/x" }) } }
    paymentIntents = { retrieve: async () => ({ metadata: {}, payment_method: null }), create: async (_p: unknown, o: Record<string, unknown>) => (charges.push(o), chargeImpl()) }
    paymentMethods = { detach: async () => ({}) }
  },
}))
vi.mock("../db/client", () => {
  const query = async (sql: string, args: unknown[] = []) => {
    queries.push({ sql, args })
    if (sql.includes("from stripe_customers where client_id")) return { rows: [{ customer_id: "cus_1" }] }
    if (sql.includes("from online_payments where id = $1 for update")) return { rows: onlineRow ? [onlineRow] : [] }
    if (sql.includes("kind in ('oxxo', 'spei')")) return { rows: [], rowCount: onItsWay ? 1 : 0 }
    if (sql.includes("from stripe_customers where autopay")) return { rows: [{ client_id: "cli-0001", customer_id: "cus_1", payment_method_id: "pm_1" }] }
    return { rows: [], rowCount: 1 }
  }
  return { getPool: () => ({ query, connect: async () => ({ query, release: () => undefined }) }), hasDatabase: () => true }
})
const addPayment = vi.fn(async (p: Record<string, unknown>) => ({ id: "pay_new", ...p }))
vi.mock("./db-server", () => ({
  loadClient: async () => client({ services: [newService("internet", { monthly: 396, plan: "200M", start: "2026-09-01", pppoeUser: "ana", status: "suspendido" })] }),
  loadPayments: async () => [],
  portalAddress: async () => "https://www.gigafazt.com/mi-cuenta#x",
  addPayment: (p: Record<string, unknown>) => addPayment(p),
}))
vi.mock("../reports/notify", () => ({ sendText: vi.fn(async () => ({ telegram: null, webhook: null })) }))

describe("WispDavor phase 2: Stripe flow (mocked)", () => {
  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x"
    created.length = 0
    queries.length = 0
    addPayment.mockClear()
  })

  it("Checkout per method: card (saved for auto-pay), OXXO 5 days, SPEI as a Mexican bank transfer", async () => {
    const { startCheckout } = await import("./stripe-server")
    // A fixed day in November: the amount owed depends on today (on December 1 a fourth month is due).
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-20T18:00:00Z") })
    try {
      await startCheckout(client(), "card", true, "https://www.gigafazt.com/mi-cuenta#tok")
      await startCheckout(client(), "oxxo", false, "https://www.gigafazt.com/mi-cuenta#tok")
      await startCheckout(client(), "spei", false, "https://www.gigafazt.com/mi-cuenta#tok")
    } finally {
      vi.useRealTimers()
    }
    expect(created[0]).toMatchObject({ mode: "payment", allowed_payment_method_types: ["card"], payment_intent_data: { setup_future_usage: "off_session", metadata: { kind: "card", autopay: "1" } }, success_url: "https://www.gigafazt.com/mi-cuenta?pago=ok#tok" })
    expect(created[1]).toMatchObject({ allowed_payment_method_types: ["oxxo"], payment_method_options: { oxxo: { expires_after_days: 5 } } })
    expect(created[2]).toMatchObject({ allowed_payment_method_types: ["customer_balance"], payment_method_options: { customer_balance: { funding_type: "bank_transfer", bank_transfer: { type: "mx_bank_transfer" } } } })
    // The amount comes from the ledger (from September, nothing paid): 3 months.
    expect((created[0].line_items as { price_data: { unit_amount: number } }[])[0].price_data.unit_amount).toBe(396 * 3 * 100)
  })

  it("a paid Checkout becomes one Cobranza payment; the same event again adds nothing", async () => {
    const { handleEvent } = await import("./stripe-server")
    const event = { type: "checkout.session.completed", data: { object: { id: "cs_1", payment_status: "paid", payment_intent: "pi_1", amount_total: 39600 } } } as never
    onlineRow = { client_id: "cli-0001", kind: "spei", amount: 396, status: "pending" }
    await handleEvent(event)
    expect(addPayment).toHaveBeenCalledTimes(1)
    // A fixed id from Stripe's payment: a retry after a failure is the same Cobranza record, not a second one.
    expect(addPayment.mock.calls[0][0]).toMatchObject({ id: "stripe-pi_1", clientId: "cli-0001", amount: 396, method: "transferencia", reference: "Stripe pi_1" })
    onlineRow = { ...onlineRow, status: "paid" }
    await handleEvent(event)
    expect(addPayment).toHaveBeenCalledTimes(1)
  })

  it("auto-pay charges only on days 1, 5 and 9", async () => {
    const { runAutopay } = await import("./stripe-server")
    expect(await runAutopay("2026-12-02")).toMatchObject({ day: false, charged: 0 })
    expect(await runAutopay("2026-12-01")).toMatchObject({ day: true, charged: 1 })
  })
  it("auto-pay: one charge per client, day and amount; only a real decline tells the client", async () => {
    const { runAutopay } = await import("./stripe-server")
    charges.length = 0
    await runAutopay("2026-12-01")
    // The amount is in the key: a rerun that day for another amount isn't refused as a reused key.
    expect(String(charges.at(-1)?.idempotencyKey)).toMatch(/^autopay-cli-0001-2026-12-01-\d+$/)
    const failedRows = () => queries.filter((q) => q.sql.includes("'failed'")).length
    // No connection to Stripe: not the card; nothing recorded as failed (no "cobro fallido" to the client).
    chargeImpl = async () => { throw Object.assign(new Error("connect ECONNRESET"), { type: "StripeConnectionError" }) }
    const before = failedRows()
    expect(await runAutopay("2026-12-01")).toMatchObject({ failed: 1, charged: 0 })
    expect(failedRows()).toBe(before)
    // A declined card: recorded as failed (the client hears about it once).
    chargeImpl = async () => { throw Object.assign(new Error("Your card was declined."), { type: "StripeCardError", raw: { payment_intent: { id: "pi_declined" } } }) }
    expect(await runAutopay("2026-12-01")).toMatchObject({ failed: 1 })
    expect(failedRows()).toBe(before + 1)
    chargeImpl = async () => ({ id: "pi_auto", status: "processing", amount_received: 0 })
  })
  it("auto-pay skips a client with an OXXO or SPEI payment on its way", async () => {
    const { runAutopay } = await import("./stripe-server")
    onItsWay = true
    expect(await runAutopay("2026-12-05")).toMatchObject({ charged: 0, skipped: 1 })
    onItsWay = false
  })
})

describe("Online amounts and Stripe's 10 MXN minimum (2026-11-21 review)", () => {
  it("a leftover under 10 MXN goes with the next month; nothing under 10 is offered", async () => {
    const { amountToCharge, methodsFor } = await import("./online")
    expect(amountToCharge({ owed: 3.5, nextCharge: 396 })).toBe(399.5)
    expect(amountToCharge({ owed: 396, nextCharge: 396 })).toBe(396)
    expect(amountToCharge({ owed: 0, nextCharge: 396 })).toBe(396)
    expect(methodsFor(9.99)).toEqual([])
    expect(methodsFor(10)).toEqual(["card", "oxxo", "spei"])
    expect(methodsFor(10000.01)).toEqual(["card", "spei"])
  })
})
