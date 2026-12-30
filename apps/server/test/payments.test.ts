import { cashOnDelivery } from "@mifanwy/commerce"
import { payMongo } from "@mifanwy/paymongo"
import { sql } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { startFakePayMongo } from "./fake-paymongo.ts"
import { startTestStore, type TestStore } from "./helpers.ts"

let s: TestStore
let bank: Awaited<ReturnType<typeof startFakePayMongo>>
let n = 0
let product: any
let variant: any
const phone = { shipping_address: { name: "Ana", phone: "09170000000", line1: "1 Main St", city: "Town", postal_code: "1000", country: "ph" } }

beforeAll(async () => {
  bank = await startFakePayMongo("sk_test_1", "whsk_1")
  s = await startTestStore([], {
    currency: "php",
    payments: [cashOnDelivery({ max_subtotal: 100_00 }), payMongo({ secretKey: "sk_test_1", webhookSecret: "whsk_1", apiUrl: bank.url })],
  })
})
afterAll(async () => { await s?.stop(); await bank?.stop() })
beforeEach(async () => {
  product = await s.product(`item-${++n}`)
  variant = product.variants[0]
  bank.state.down = false
})
const order = async (method: string, quantity = 1, change = {}) => {
  const cart = await s.cartWith([{ variant_id: variant.id, quantity }])
  return { cart, ...(await s.checkout(cart, method, { ...phone, ...change })) }
}
const look = async (id: string) => {
  const { order } = (await s.admin("GET", `/orders/${id}`)).body
  return [order.status, order.payment_status]
}
const stock = () => s.stockOf(product.id, variant.sku)
const act = (id: string, what: string, body?: object) => s.admin("POST", `/orders/${id}/${what}`, body)

describe("cash on delivery", () => {
  it("confirms at once, and is paid when the courier hands over the cash", async () => {
    const { body } = await order("cod")
    expect(body.order).toMatchObject({ status: "confirmed", payment_status: "on_delivery", due_at: null, payment_url: null })
    expect((await act(body.order.id, "paid")).body.error.code).toBe("not_shipped")
    await act(body.order.id, "ship", {})
    expect((await act(body.order.id, "paid")).body.order.payment_status).toBe("paid")
    expect((await act(body.order.id, "returned", { restock: true })).status).toBe(409)
  })

  it("takes a refused parcel back, with or without its stock", async () => {
    for (const [restock, left] of [[true, 10], [false, 8]] as const) {
      const { body } = await order("cod", 2)
      await act(body.order.id, "ship", {})
      expect(await stock()).toEqual([8, 0])
      expect((await act(body.order.id, "returned", { restock })).status).toBe(200)
      expect(await look(body.order.id)).toEqual(["returned", "unpaid"])
      expect(await stock()).toEqual([left, 0])
      expect((await act(body.order.id, "returned", { restock })).status).toBe(409)
      expect((await act(body.order.id, "paid")).status).toBe(409)
    }
  })

  it("can be canceled before it ships", async () => {
    const { body } = await order("cod")
    await act(body.order.id, "cancel")
    expect(await look(body.order.id)).toEqual(["canceled", "unpaid"])
    expect(await stock()).toEqual([10, 0])
  })

  it("needs a phone number, and is not offered above the limit", async () => {
    const { cart, body } = await order("cod", 1, { shipping_address: { ...phone.shipping_address, phone: undefined } })
    expect(body.error.code).toBe("phone_needed")
    expect(await stock()).toEqual([10, 0])
    expect((await s.checkout(cart, "cod", phone)).status).toBe(201)

    const big = await s.cartWith([{ variant_id: variant.id, quantity: 6 }])
    const { payment } = (await s.store("GET", `/carts/${big.id}/checkout-options`)).body
    expect(payment.map((p: any) => p.code)).not.toContain("cod")
    expect((await s.checkout(big, "cod", phone)).body.error.code).toBe("unknown_payment_method")
  })
})

describe("PayMongo", () => {
  const start = async (quantity = 1) => {
    const result = await order("paymongo", quantity, { return_url: "http://shop.test/orders/last" })
    const session = [...bank.sessions.values()].at(-1)
    return { ...result, order: result.body.order, session }
  }
  const send = ({ body, signature }: { body: string; signature: string }) =>
    s.app.inject({ method: "POST", url: "/webhooks/payments/paymongo", payload: body, headers: { "content-type": "application/json", "paymongo-signature": signature } })

  it("sends the shopper to a page with the exact total, without the order's secret id", async () => {
    const { body, order, session } = await start()
    expect(body.redirect_url).toBe(session.attributes.checkout_url)
    expect(order.payment_url).toBe(body.redirect_url)
    expect(session.attributes).toMatchObject({
      line_items: [{ amount: order.total, currency: "PHP", quantity: 1 }],
      payment_method_types: ["gcash", "paymaya", "qrph", "card"], reference_number: String(order.number),
    })
    expect(JSON.stringify(session)).not.toContain(order.id)
  })

  it("confirms on a signed message, once", async () => {
    const { order, session } = await start()
    bank.pay(session.id)
    expect((await send(bank.message(session.id))).statusCode).toBe(200)
    expect((await send(bank.message(session.id))).statusCode).toBe(200)
    expect(await look(order.id)).toEqual(["confirmed", "paid"])
    expect((await s.store("GET", `/orders/${order.id}`)).body.order.payment_url).toBeNull()
  })

  it("refuses forged, changed and wrong-mode messages", async () => {
    const { order, session } = await start()
    bank.pay(session.id)
    expect((await send(bank.message(session.id, { secret: "guess" }))).statusCode).toBe(401)
    expect((await send(bank.message(session.id, { part: "li", livemode: true }))).statusCode).toBe(401)
    const real = bank.message(session.id)
    expect((await send({ ...real, body: real.body.replace("evt_1", "evt_2") })).statusCode).toBe(401)
    expect((await send({ ...real, signature: "" })).statusCode).toBe(401)
    expect((await send(bank.message(session.id, { change: (x) => { x.attributes.payments[0].attributes.amount = 1 } }))).statusCode).toBe(409)
    expect(await look(order.id)).toEqual(["pending", "unpaid"])
  })

  it("ignores sales that the same account made elsewhere", async () => {
    const { session } = await start()
    bank.pay(session.id)
    expect((await send(bank.message(session.id, { change: (x) => { x.id = "cs_other"; x.attributes.metadata = null } }))).statusCode).toBe(200)
  })

  it("asks PayMongo when the shopper comes back before the message", async () => {
    const { order, session } = await start()
    const check = async () => (await s.store("POST", `/orders/${order.id}/check-payment`, {})).body.order.status
    expect(await check()).toBe("pending")
    bank.pay(session.id)
    expect(await check()).toBe("confirmed")
  })

  it("lets the shopper choose another way to pay, unless a payment is running", async () => {
    const { cart, order, session } = await start()
    session.busy = true
    expect((await s.store("POST", `/orders/${order.id}/abandon`, {})).body.error.code).toBe("payment_in_progress")
    expect(await look(order.id)).toEqual(["pending", "unpaid"])
    session.busy = false
    expect((await s.store("POST", `/orders/${order.id}/abandon`, {})).body.order.status).toBe("canceled")
    expect(session.attributes.status).toBe("expired")
    expect((await s.checkout(cart, "cod", phone)).body.order.status).toBe("confirmed")
  })

  it("does not let a shopper abandon an order that is confirmed", async () => {
    const { order, session } = await start()
    bank.pay(session.id)
    expect((await s.store("POST", `/orders/${order.id}/abandon`, {})).body.error.code).toBe("already_confirmed")
    expect(await look(order.id)).toEqual(["confirmed", "paid"])
  })

  it("refunds a paid order once", async () => {
    const { order, session } = await start()
    bank.pay(session.id)
    await send(bank.message(session.id))
    const before = bank.refunds.length
    await act(order.id, "cancel")
    await act(order.id, "cancel")
    expect(bank.refunds.length).toBe(before + 1)
    expect(bank.refunds.at(-1).attributes).toMatchObject({ amount: order.total, payment_id: `pay_${session.id}` })
    expect(await look(order.id)).toEqual(["canceled", "refunded"])
  })

  it("says so when a refund fails, and keeps the order marked as paid", async () => {
    const { order, session } = await start()
    bank.pay(session.id)
    await send(bank.message(session.id))
    bank.state.refund = "failed"
    expect((await act(order.id, "cancel")).body.error.code).toBe("refund_failed")
    bank.state.refund = "succeeded"
    expect(await look(order.id)).toEqual(["canceled", "paid"])
  })

  it("keeps the cart when PayMongo is down", async () => {
    bank.state.down = true
    const { cart, status, body } = await order("paymongo")
    expect([status, body.error.code]).toEqual([502, "payment_unavailable"])
    expect(await stock()).toEqual([10, 0])
    bank.state.down = false
    expect((await s.checkout(cart, "paymongo", phone)).status).toBe(201)
  })

  it("closes the payment page of an old order, but confirms one that was paid", async () => {
    const [unpaid, paid, running] = [await start(), await start(), await start()]
    bank.pay(paid.session.id)
    running.session.busy = true
    await s.db.execute(sql`update "order" set created_at = now() - interval '2 hours' where status = 'pending'`)
    await s.kernel.services.orders.expireUnpaid(60)
    expect(await look(unpaid.order.id)).toEqual(["canceled", "unpaid"])
    expect(unpaid.session.attributes.status).toBe("expired")
    expect(await look(paid.order.id)).toEqual(["confirmed", "paid"])
    expect(await look(running.order.id)).toEqual(["pending", "unpaid"])
  })
})
