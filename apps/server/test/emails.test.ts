import { cashOnDelivery, schema } from "@mifanwy/commerce"
import { type Email, orderEmails, smtp } from "@mifanwy/emails"
import { eq, sql } from "drizzle-orm"
import type { AddressInfo } from "node:net"
import { SMTPServer } from "smtp-server"
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest"
import { startTestStore, type TestStore } from "./helpers.ts"

let s: TestStore
let n = 0
let variant: string
let outbox: Email[] = []
const mailServer = { down: false }

beforeAll(async () => {
  const sender = { async send(email: Email) { if (mailServer.down) throw new Error("mail server is down"); outbox.push(email) } }
  s = await startTestStore([orderEmails({
    sender, shopEmail: "shop@shop.test", storefrontUrl: "http://shop.test", adminUrl: "http://admin.test", locale: "en-PH",
    words: { shipped: ({ order }) => ({ heading: `Parcel ${order.number} left` }) },
  })], { currency: "php", payments: [cashOnDelivery()] })
})
afterAll(() => s?.stop())
beforeEach(async () => {
  variant = (await s.product(`mail-${++n}`)).variants[0].id
  mailServer.down = false
  outbox = []
})
const send = async () => { await s.kernel.deliverEvents(); await s.kernel.services.emails.sendWaiting() }
const order = async (method = "cod", change = {}) => {
  const cart = await s.cartWith([{ variant_id: variant, quantity: 2 }])
  const address = { name: "Ana <b>Cruz</b>", phone: "0917", line1: "1 Main St", city: "Town", postal_code: "1000", country: "ph" }
  return (await s.checkout(cart, method, { shipping_address: address, ...change })).body.order
}
const mailsOf = async (id: string) => (await s.admin("GET", `/orders/${id}/emails`)).body.emails

it("writes to the buyer and the shop about a new order, once", async () => {
  const { id, number } = await order()
  await send()
  await s.kernel.emit(s.db, "order.confirmed", { order_id: id })
  await send()
  expect(outbox.map((m) => [m.to, m.subject, m.reply_to])).toEqual([
    ["ana@shop.test", `Order ${number} is confirmed`, "shop@shop.test"],
    ["shop@shop.test", `New order ${number}, ₱45.00`, undefined],
  ])
  const [buyer, shop] = outbox
  expect(buyer!.html).toContain(`http://shop.test/orders/${id}`)
  expect(buyer!.text).toContain("Please have ₱45.00 in cash ready")
  expect(shop!.html).toContain(`http://admin.test/#/orders/${id}`)
  // What a buyer types can never become part of the page.
  expect(buyer!.html).toContain("Ana &#60;b&#62;Cruz")
  expect(buyer!.html).not.toContain("<b>")
})

it("sends tracking when it ships, with the developer's own words", async () => {
  const { id, number } = await order()
  await s.admin("POST", `/orders/${id}/ship`, { tracking: "JT123" })
  await send()
  const shipped = outbox.find((m) => m.subject.includes("on its way"))!
  expect(shipped.text).toContain(`Parcel ${number} left`)
  expect(shipped.text).toContain("JT123")
})

it("tells the buyer about a canceled order and its refund, but not about one that was never paid", async () => {
  const paid = await order("test")
  await s.admin("POST", `/orders/${paid.id}/cancel`)
  await send()
  expect(outbox.find((m) => m.subject.includes("canceled"))!.text).toContain("We are returning ₱45.00")

  outbox = []
  const left = await order("gateway")
  await s.store("POST", `/orders/${left.id}/abandon`, {})
  await send()
  expect(outbox).toEqual([])
  await s.webhook({ reference: `gw_${left.id}`, status: "paid", amount: left.total })
  await send()
  expect(outbox.map((m) => m.subject)).toEqual([`Order ${left.number} needs a refund`])
})

it("tries again when the mail server is down, and lets staff resend", async () => {
  const { id } = await order()
  mailServer.down = true
  await send()
  expect((await mailsOf(id))[0]).toMatchObject({ status: "waiting", attempts: 1, last_error: "mail server is down" })
  mailServer.down = false
  await send()
  expect(outbox).toEqual([])
  await s.db.execute(sql`update order_email set next_attempt_at = now()`)
  await send()
  expect(outbox).toHaveLength(2)

  expect((await s.admin("POST", `/orders/${id}/emails/confirmed/resend`)).status).toBe(200)
  await send()
  expect(outbox).toHaveLength(3)
  expect((await s.admin("POST", `/orders/${id}/emails/shipped/resend`)).status).toBe(404)
})

it("gives up in the end, and says so", async () => {
  const { id } = await order()
  mailServer.down = true
  await s.kernel.deliverEvents()
  await s.db.execute(sql`update order_email set attempts = 6 where order_id = ${id}`)
  await send()
  expect((await mailsOf(id)).map((m: any) => m.status)).toEqual(["failed", "failed"])
})

it("does not write to buyers of a marketplace", async () => {
  const { id } = await order()
  await s.db.insert(schema.channels).values({ id: "market", name: "Market", kind: "marketplace" })
  await s.db.update(schema.orders).set({ channel_id: "market" }).where(eq(schema.orders.id, id))
  await send()
  expect(outbox.map((m) => m.to)).toEqual(["shop@shop.test"])
})

it("shows a message as a page that cannot run scripts, to staff only", async () => {
  const { id } = await order()
  const url = `/admin/orders/${id}/emails/confirmed/preview`
  const page = await s.app.inject({ url, headers: { authorization: `Bearer ${s.token}` } })
  expect(page.headers["content-type"]).toContain("text/html")
  expect(page.headers["content-security-policy"]).toContain("sandbox")
  expect((await s.app.inject(url)).statusCode).toBe(401)
})

it("speaks SMTP", async () => {
  const got: { to: string[]; raw: string }[] = []
  const server = new SMTPServer({
    authOptional: true, disabledCommands: ["STARTTLS"],
    onData(stream, session, done) {
      let raw = ""
      stream.on("data", (c) => { raw += c }).on("end", () => { got.push({ to: session.envelope.rcptTo.map((r) => r.address), raw }); done() })
    },
  })
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
  const { port } = server.server.address() as AddressInfo
  await smtp({ url: `smtp://127.0.0.1:${port}`, from: "Shop <orders@shop.test>" }).send({ to: "ana@shop.test", reply_to: "shop@shop.test", subject: "Salamat", html: "<p>Hi</p>", text: "Hi" })
  await new Promise<void>((closed) => server.close(closed))
  expect(got[0]!.to).toEqual(["ana@shop.test"])
  expect(got[0]!.raw).toMatch(/From: Shop <orders@shop\.test>[\s\S]*Reply-To: shop@shop\.test[\s\S]*Subject: Salamat/)
})
