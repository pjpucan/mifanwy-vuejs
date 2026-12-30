import { type ImageStorage, type PaymentProvider, testPayments } from "@mifanwy/commerce"
import { type CommerceModule, connect } from "@mifanwy/framework"
import { starterSections } from "@mifanwy/starter-sections"
import { warehouse } from "@mifanwy/warehouse"
import { createHmac } from "node:crypto"
import { createApp } from "../src/app.ts"

/** A gateway like the real ones: the shopper pays on its page, then it sends a signed message. */
export function fakeGateway() {
  const calls = { cancel: [] as string[], refund: [] as string[] }
  const control = { failStart: false }
  const sign = (body: string) => createHmac("sha256", "secret").update(body).digest("hex")
  const provider: PaymentProvider = {
    code: "gateway",
    name: "Gateway",
    async start(r) {
      if (control.failStart) throw new Error("gateway is down")
      return { reference: `gw_${r.idempotency_key}`, status: "pending", redirect_url: "https://pay.example/1" }
    },
    async cancel(reference) { calls.cancel.push(reference) },
    async refund(reference) { calls.refund.push(reference) },
    async webhook(rawBody, headers) {
      if (headers["x-signature"] !== sign(rawBody.toString())) {
        const { CommerceError } = await import("@mifanwy/framework")
        throw new CommerceError("bad_signature", "Signature does not match", 401)
      }
      return JSON.parse(rawBody.toString())
    },
  }
  return { provider, calls, control, sign }
}

/** Starts the whole API on an empty database. TEST_DATABASE_URL must point at one that can be wiped. */
export async function startTestStore(extra: CommerceModule[] = [], { currency = "usd", payments = [] as PaymentProvider[] } = {}) {
  const url = process.env.TEST_DATABASE_URL
  if (!url || !new URL(url).pathname.includes("test")) {
    throw new Error('Set TEST_DATABASE_URL to a database with "test" in its name. The tests erase it.')
  }
  const { db, close } = connect(url)
  await db.execute("drop schema if exists public cascade")
  await db.execute("drop schema if exists drizzle cascade")
  await db.execute("create schema public")
  const gateway = fakeGateway()
  const files = new Map<string, Buffer>()
  const images: ImageStorage = {
    async save(name, data) { files.set(name, data) },
    async read(name) { return files.get(name) ?? null },
  }
  const { app, kernel } = await createApp(db, {
    currency, payments: [testPayments, gateway.provider, ...payments], modules: [starterSections(), warehouse(), ...extra],
    images, storefrontUrl: "http://shop.test",
    storefrontOrigins: ["http://shop.test"], secureCookies: false,
  })
  await kernel.migrate()
  await app.ready()

  await kernel.services.auth.createStaff("owner@shop.test", "long-password", "owner")
  const { token } = await kernel.services.auth.signIn("owner@shop.test", "long-password")

  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await app.inject({
      method: method as "GET", url: path, headers,
      ...(body !== undefined && { payload: body as object }),
    })
    return { status: res.statusCode, body: res.json(), headers: res.headers }
  }
  const store = (method: string, path: string, body?: unknown) => call(method, `/store${path}`, body)
  const admin = (method: string, path: string, body?: unknown, as = token) =>
    call(method, `/admin${path}`, body, { authorization: `Bearer ${as}` })

  const shipping = (await admin("POST", "/shipping-options", { name: "Standard", amount: 500, free_from: 100_00 })).body.shipping_option

  async function product(handle: string, stock = 10, price = 2000) {
    const { body } = await admin("POST", "/products", {
      handle, title: handle, status: "published", sku_prefix: handle.toUpperCase(), currency, price, stock,
      options: [
        { name: "Colour", values: [{ value: "Black", swatch: "#111111" }, { value: "White" }] },
        { name: "Size", values: [{ value: "S" }, { value: "M" }] },
      ],
    })
    return (await admin("GET", `/products/${body.product.id}`)).body.product
  }
  async function cartWith(items: { variant_id: string; quantity: number }[], customization?: unknown) {
    const { body } = await store("POST", "/carts")
    return (await store("POST", `/carts/${body.cart.id}/lines`, { items, customization })).body.cart
  }
  function checkout(cart: { id: string; subtotal: number }, method = "test", change: Record<string, unknown> = {}) {
    return store("POST", `/carts/${cart.id}/checkout`, {
      email: "ana@shop.test", shipping_option_id: shipping.id, payment_method: method,
      expected_total: cart.subtotal + (cart.subtotal >= 100_00 ? 0 : 500),
      shipping_address: { name: "Ana", line1: "1 Main St", city: "Town", postal_code: "1000", country: "ph" },
      ...change,
    })
  }
  const webhook = (message: object, signature?: string) => {
    const payload = JSON.stringify(message)
    return app.inject({
      method: "POST", url: "/webhooks/payments/gateway", payload,
      headers: { "content-type": "application/json", "x-signature": signature ?? gateway.sign(payload) },
    })
  }
  const stockOf = async (productId: string, sku: string) => {
    const v = (await admin("GET", `/products/${productId}`)).body.product.variants.find((x: { sku: string }) => x.sku === sku)
    return [v.stocked, v.reserved]
  }
  return {
    app, kernel, db, token, call, store, admin, product, cartWith, checkout, webhook, stockOf, gateway,
    stop: async () => { await app.close(); await close() },
  }
}
export type TestStore = Awaited<ReturnType<typeof startTestStore>>
