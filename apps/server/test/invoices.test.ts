import { cashOnDelivery, schema } from "@mifanwy/commerce"
import { type InvoiceSettings, invoices } from "@mifanwy/invoices"
import { eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest"
import { startTestStore, type TestStore } from "./helpers.ts"

let s: TestStore
let n = 0
let variant: string
let productId: string
const shop = {
  enabled: true, registered: true, registered_name: "Ana's Goods", trade_name: "", tax_id: "123-456-789-00000", address: "1 Main St\nTown",
  permit: "Permit no. 1", prefix: "A", issue_on: "confirmed" as const, last_number: null as number | null,
}
const save = async (change: Partial<InvoiceSettings> = {}, next = {}) => {
  const { settings } = (await s.admin("GET", "/invoice-settings")).body
  return s.admin("PUT", "/invoice-settings", { settings: { ...settings, ...change }, ...next })
}
const order = async (method = "cod", change = {}) => {
  const cart = await s.cartWith([{ variant_id: variant, quantity: 2 }])
  const address = { name: "Ana <i>Cruz</i>", phone: "0917", line1: "1 Main St", city: "Town", postal_code: "1000", country: "ph" }
  const { order } = (await s.checkout(cart, method, { shipping_address: address, ...change })).body
  await s.kernel.deliverEvents()
  return order
}
const of = async (id: string) => (await s.admin("GET", `/orders/${id}/invoices`)).body.invoices
const issue = (id: string, body = {}) => s.admin("POST", `/orders/${id}/invoices`, body)
const html = async (url: string) => (await s.app.inject({ url, headers: { authorization: `Bearer ${s.token}` } })).body
const month = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Manila" }).slice(0, 7)

beforeAll(async () => {
  s = await startTestStore([invoices({ currency: "php", locale: "en-PH", country: "PH" })], { currency: "php", payments: [cashOnDelivery()] })
})
afterAll(() => s?.stop())
beforeEach(async () => {
  const product = await s.product(`inv-${++n}`, 100)
  productId = product.id
  variant = product.variants[0].id
})

it("issues nothing until the owner has filled in the business and its permit", async () => {
  expect(await of((await order()).id)).toEqual([])
  expect((await s.store("GET", "/tax")).body.tax).toBeNull()
  expect((await save({ ...shop, registered_name: "" })).body.error.message).toContain("registered name")
  expect((await save({ ...shop, tax_id: "12" })).body.error.message).toContain("branch code")
  expect((await save({ ...shop, permit: "" })).body.error.code).toBe("permit_needed")
  expect((await save(shop)).status).toBe(200)
  expect((await s.store("GET", "/tax")).body.tax).toEqual({ name: "VAT", rate_bps: 1200 })
})

it("lets only the owner change the settings", async () => {
  await s.kernel.services.auth.createStaff("manager@shop.test", "long-password", "manager")
  const { token } = await s.kernel.services.auth.signIn("manager@shop.test", "long-password")
  expect((await s.admin("PUT", "/invoice-settings", {}, token)).status).toBe(403)
  expect((await s.admin("GET", "/invoice-settings", undefined, token)).status).toBe(200)
})

it("numbers each order's invoice once and shows the VAT inside the total", async () => {
  const { id, total } = await order()
  await s.kernel.emit(s.db, "order.confirmed", { order_id: id })
  await s.kernel.deliverEvents()
  const list = await of(id)
  expect(list).toHaveLength(1)
  expect(total).toBe(4500)
  // 45.00 with 12% inside is 40.18 and 4.82.
  expect(list[0]).toMatchObject({ number: "A000001", total: 4500, tax: { net: 4018, amount: 482 } })
  const page = await html(`/admin/invoices/${list[0].id}`)
  for (const part of ["VAT Reg. TIN 123-456-789-00000", "₱40.18", "₱4.82", "₱45.00", "Delivery, Standard", "Permit no. 1", "Less: Withholding Tax", "Ana &#60;i&#62;Cruz"]) expect(page).toContain(part)
  expect(page).not.toContain("<i>")
  expect(page).not.toContain("NOT VALID FOR CLAIM")
})

it("lets the buyer see it with the order's secret id only", async () => {
  const a = await order()
  const b = await order()
  const [mine] = (await s.store("GET", `/orders/${a.id}/invoices`)).body.invoices
  expect((await s.app.inject(`/store/orders/${a.id}/invoices/${mine.id}`)).headers["content-security-policy"]).toContain("sandbox")
  expect((await s.app.inject(`/store/orders/${b.id}/invoices/${mine.id}`)).statusCode).toBe(404)
  expect((await s.app.inject(`/admin/invoices/${mine.id}`)).statusCode).toBe(401)
})

it("gives numbers with no gaps when many are issued at once", async () => {
  await save({ issue_on: "by_hand" })
  const ids: string[] = []
  for (let i = 0; i < 6; i++) ids.push((await order()).id)
  const done = await Promise.all([...ids, ids[0]!].map((id) => issue(id)))
  expect(done.filter((r) => r.status === 201)).toHaveLength(6)
  const numbers = done.filter((r) => r.status === 201).map((r) => Number(r.body.invoice.number.slice(1))).sort((a, b) => a - b)
  expect(numbers).toEqual(numbers.map((_, i) => numbers[0]! + i))
  await save({ issue_on: "confirmed" })
})

it("takes the invoice back when an order is canceled or its parcel is refused", async () => {
  const a = await order()
  await s.admin("POST", `/orders/${a.id}/cancel`)
  const b = await order()
  await s.admin("POST", `/orders/${b.id}/ship`, { tracking: null })
  await s.admin("POST", `/orders/${b.id}/returned`, { restock: true })
  await s.kernel.deliverEvents()
  for (const { id } of [a, b]) {
    const [invoice, note] = await of(id)
    expect(invoice.credited).toBe(true)
    expect(note).toMatchObject({ kind: "credit_note", total: invoice.total })
    const page = await html(`/admin/invoices/${note.id}`)
    expect(page).toContain(`Takes back invoice ${invoice.number}`)
    expect(page).toContain("NOT VALID FOR CLAIM OF INPUT TAX")
  }
  expect((await issue(a.id)).status).toBe(409)
})

it("corrects a buyer with a credit note and a new invoice, and leaves the first one as it was", async () => {
  const { id } = await order()
  const [first] = await of(id)
  expect((await issue(id)).body.error.code).toBe("already_invoiced")
  await s.admin("POST", `/invoices/${first.id}/credit`, { reason: "Wrong buyer" })
  expect((await s.admin("POST", `/invoices/${first.id}/credit`, { reason: "Wrong buyer" })).status).toBe(409)
  const before = await html(`/admin/invoices/${first.id}`)
  expect((await s.admin("GET", `/invoices?month=${month}`)).body.missing.map((o: any) => o.id)).toContain(id)
  const buyer = { name: "=Cruz Trading", tax_id: "999-888-777-00000", address: "2 Side St" }
  expect((await issue(id, { buyer, withheld: 40 })).body.invoice.buyer).toEqual(buyer)
  await save({ registered_name: "New Name" })
  expect(await html(`/admin/invoices/${first.id}`)).toBe(before)
  expect((await s.admin("GET", `/invoices?month=${month}`)).body.missing.map((o: any) => o.id)).not.toContain(id)
})

it("uses the company's name and tax number", async () => {
  const { company } = (await s.admin("POST", "/companies", { name: "Northside School", tax_id: "111-222-333-00000" })).body
  await save({ issue_on: "by_hand" })
  const { id } = await order()
  await s.db.update(schema.orders).set({ company_id: company.id }).where(eq(schema.orders.id, id))
  expect((await issue(id)).body.invoice.buyer).toMatchObject({ name: "Northside School", tax_id: "111-222-333-00000" })
  await save({ issue_on: "confirmed" })
})

it("leaves another vendor's items to that vendor, unless the shop chooses otherwise", async () => {
  const { vendor } = (await s.admin("POST", "/vendors", { name: "Kiln", handle: "kiln", commission_bps: 1000 })).body
  await s.kernel.services.partners.setProductVendor(productId, vendor.id)
  const { id } = await order()
  expect(await of(id)).toEqual([])
  expect((await issue(id)).body.error.code).toBe("vendor_items")
  await save({ vendor_items: true })
  expect((await issue(id)).status).toBe(201)
  await save({ vendor_items: false })
})

it("stops at the last approved number, without stopping the shop", async () => {
  const { next_invoice } = (await s.admin("GET", "/invoice-settings")).body
  await save({ last_number: next_invoice })
  const a = await order()
  const b = await order()
  expect(await of(a.id)).toHaveLength(1)
  expect(await of(b.id)).toEqual([])
  expect((await s.admin("GET", `/orders/${b.id}`)).body.order.status).toBe("confirmed")
  expect((await issue(b.id)).body.error.code).toBe("numbers_finished")
  expect((await save({}, { next_invoice: 1 })).body.error.code).toBe("number_used")
  await save({ last_number: null })
  expect((await issue(b.id)).status).toBe(201)
})

it("exports a month that adds up and is safe to open in Excel", async () => {
  const { invoices } = (await s.admin("GET", `/invoices?month=${month}`)).body
  const csv = await html(`/admin/invoices/export?month=${month}`)
  const rows = csv.trim().split("\r\n").slice(1)
  expect(rows).toHaveLength(invoices.length)
  const total = invoices.reduce((all: number, i: any) => all + (i.kind === "invoice" ? i.total : -i.total), 0)
  const sum = rows.reduce((all: number, r: string) => all + Math.round(Number(r.split(",").at(-2)) * 100), 0)
  expect(sum).toBe(total)
  expect(csv).toContain(`"'=Cruz Trading"`)
  expect(JSON.parse(await html(`/admin/invoices/export?month=${month}&format=json`))).toHaveLength(invoices.length)
  expect((await s.admin("GET", "/invoices?month=2026-13")).status).toBe(400)
})

it("shows no VAT and adds the note when the shop is not registered", async () => {
  await save({ registered: false })
  const { id } = await order()
  const [invoice] = await of(id)
  expect(invoice.tax).toBeNull()
  const page = await html(`/admin/invoices/${invoice.id}`)
  expect(page).toContain("Non-VAT Reg. TIN")
  expect(page).toContain("NOT VALID FOR CLAIM OF INPUT TAX")
  expect(await html("/admin/invoice-sample")).toContain("This is not an invoice")
})
