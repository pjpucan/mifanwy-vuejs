import { cashOnDelivery } from "@mifanwy/commerce"
import { invoices } from "@mifanwy/invoices"
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest"
import { startTestStore, type TestStore } from "./helpers.ts"

let s: TestStore
let n = 0
let product: any
beforeAll(async () => {
  s = await startTestStore([invoices({ currency: "php", country: "PH", locale: "en-PH" })], { currency: "php", payments: [cashOnDelivery({ max_subtotal: 3500 })] })
})
afterAll(() => s?.stop())
beforeEach(async () => { product = await s.product(`disc-${++n}`, 100) })

const make = async (change = {}) => {
  const code = `CODE-${++n}`
  const { status, body } = await s.admin("POST", "/discounts", { code, kind: "percent", value: 1000, ...change })
  expect(status).toBe(201)
  return body.discount
}
// Two items of 20.00. Delivery is 5.00.
const cart = () => s.cartWith([{ variant_id: product.variants[0].id, quantity: 2 }])
const use = (id: string, code: string | null) => s.store("POST", `/carts/${id}/discount`, { code })
const buy = (c: any, change = {}, method = "test") => s.checkout(c, method, { expected_total: c.items_total + (c.discount?.free_shipping ? 0 : 500), ...change })
const withCode = async (code: string) => (await use((await cart()).id, code)).body.cart

it("takes a percentage, an amount or the delivery off", async () => {
  const percent = await withCode((await make({ value: 1250 })).code.toLowerCase())
  expect(percent).toMatchObject({ subtotal: 4000, discount: { amount: 500 }, items_total: 3500 })
  expect((await buy(percent)).body.order).toMatchObject({ subtotal: 4000, discount: 500, shipping: 500, total: 4000 })

  const amount = await withCode((await make({ kind: "amount", value: 700 })).code)
  expect((await buy(amount)).body.order.total).toBe(3800)

  const free = await withCode((await make({ kind: "free_shipping" })).code)
  expect((await s.store("GET", `/carts/${free.id}/checkout-options`)).body.shipping[0].amount).toBe(0)
  expect((await buy(free)).body.order).toMatchObject({ discount: 0, shipping: 0, total: 4000 })
})

it("never goes below zero, and skips payment when nothing is left to pay", async () => {
  const code = await make({ kind: "amount", value: 9_999_00 })
  const c = await withCode(code.code)
  expect(c.items_total).toBe(0)
  await s.db.execute("update shipping_option set active = false")
  const { shipping_option } = (await s.admin("POST", "/shipping-options", { name: "Pick up", amount: 0 })).body
  const { order, redirect_url } = (await buy(c, { expected_total: 0, shipping_option_id: shipping_option.id }, "gateway")).body
  expect(order).toMatchObject({ total: 0, status: "confirmed", payment_status: "paid" })
  expect(redirect_url).toBeNull()
  expect((await s.admin("POST", `/orders/${order.id}/cancel`)).body.order.status).toBe("canceled")
  await s.db.execute("update shipping_option set active = true")
})

it("explains why a code does not work", async () => {
  const c = await cart()
  const why = async (code: string) => (await use(c.id, code)).body.error?.message
  expect(await why("NOPE")).toBe("That code is not valid")
  expect(await why((await make({ min_subtotal: 5000 })).code)).toContain("at least ₱50.00")
  expect(await why((await make({ ends_at: "2020-01-01T00:00:00Z" })).code)).toContain("has ended")
  expect(await why((await make({ starts_at: "2099-01-01T00:00:00Z" })).code)).toContain("not valid")
  expect((await s.admin("POST", "/discounts", { code: "BIG", kind: "percent", value: 10_001 })).status).toBe(400)
  const { code } = await make()
  expect((await s.admin("POST", "/discounts", { code, kind: "percent", value: 100 })).status).toBe(409)
})

it("stops working at once when it is turned off, and never charges more than the shopper saw", async () => {
  const d = await make()
  const c = await withCode(d.code)
  await s.admin("PATCH", `/discounts/${d.id}`, { active: false })
  expect((await buy(c)).body.error.code).toBe("total_changed")
  const now = (await s.store("GET", `/carts/${c.id}`)).body.cart
  expect(now).toMatchObject({ discount: null, items_total: 4000 })
  expect(now.discount_problem).toContain("not valid")
  expect((await buy(now)).body.order).toMatchObject({ discount: 0, discount_code: null, total: 4500 })
})

it("gives the last use to one of two shoppers, and gives it back when the order is canceled", async () => {
  const d = await make({ usage_limit: 1 })
  const carts = [await withCode(d.code), await withCode(d.code), await withCode(d.code)]
  const results = await Promise.all(carts.map((c) => buy(c)))
  expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409])
  expect((await use((await cart()).id, d.code)).body.error.message).toContain("used up")
  await s.admin("POST", `/orders/${results.find((r) => r.status === 201)!.body.order.id}/cancel`)
  expect((await use((await cart()).id, d.code)).status).toBe(200)
})

it("keeps the code on the cart when the shopper does not pay", async () => {
  const d = await make({ usage_limit: 1 })
  const c = await withCode(d.code)
  const { order } = (await buy(c, {}, "gateway")).body
  await s.store("POST", `/orders/${order.id}/abandon`, {})
  expect((await s.store("GET", `/carts/${c.id}`)).body.cart).toMatchObject({ status: "open", items_total: 3600 })
})

it("works once per buyer when asked to", async () => {
  const d = await make({ once_per_buyer: true })
  expect((await buy(await withCode(d.code), { email: "Lia@shop.test" })).status).toBe(201)
  const again = await buy(await withCode(d.code), { email: "lia@shop.test" })
  expect(again.body.error.code).toBe("code_used")
  expect((await buy(await withCode(d.code), { email: "ben@shop.test" })).status).toBe(201)
})

it("does not work together with company prices", async () => {
  const { company } = (await s.admin("POST", "/companies", { name: "Northside" })).body
  const c = await withCode((await make()).code)
  const b2b = (await s.admin("PUT", `/carts/${c.id}/company`, { company_id: company.id })).body.cart
  expect(b2b).toMatchObject({ discount: null, items_total: 4000 })
  expect(b2b.discount_problem).toContain("company prices")
})

it("counts payment limits and vendor shares the right way", async () => {
  const c = await cart()
  const methods = async () => (await s.store("GET", `/carts/${c.id}/checkout-options`)).body.payment.map((p: any) => p.code)
  expect(await methods()).not.toContain("cod")
  await use(c.id, (await make({ value: 2000 })).code)
  expect(await methods()).toContain("cod")
  expect(await methods()).not.toContain("free")

  const { vendor } = (await s.admin("POST", "/vendors", { name: "Kiln", handle: "kiln", commission_bps: 1000 })).body
  await s.kernel.services.partners.setProductVendor(product.id, vendor.id)
  await buy(await withCode((await make({ value: 5000 })).code))
  expect((await s.admin("GET", `/vendors/${vendor.id}/sales`)).body.sales[0]).toMatchObject({ sales: 4000, owed: 3600 })
})

it("shows staff how often a code was used, and shoppers nothing they should not see", async () => {
  const d = await make()
  const { order } = (await buy(await withCode(d.code))).body
  expect(order.discount_id).toBeUndefined()
  const row = (await s.admin("GET", "/discounts")).body.discounts.find((x: any) => x.id === d.id)
  expect(row).toMatchObject({ uses: 1, given: 400, sales: 4100 })
  expect((await s.call("GET", "/admin/discounts")).status).toBe(401)
})

it("puts the discount on the invoice and takes VAT from what was paid", async () => {
  const { settings } = (await s.admin("GET", "/invoice-settings")).body
  await s.admin("PUT", "/invoice-settings", { settings: { ...settings, enabled: true, registered: true, registered_name: "Shop", tax_id: "123-456-789-00000", address: "Town", permit: "No. 1", issue_on: "by_hand" } })
  const d = await make({ kind: "amount", value: 900 })
  const { order } = (await buy(await withCode(d.code))).body
  const { invoice } = (await s.admin("POST", `/orders/${order.id}/invoices`, {})).body
  // 36.00 with 12% inside is 32.14 and 3.86.
  expect(invoice).toMatchObject({ total: 3600, tax: { net: 3214, amount: 386 } })
  const page = (await s.app.inject({ url: `/admin/invoices/${invoice.id}`, headers: { authorization: `Bearer ${s.token}` } })).body
  expect(page).toContain(`Less: Discount (${d.code})`)
  expect(page).toContain("₱45.00")
})
