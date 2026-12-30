import { type Customizer, schema } from "@mifanwy/commerce"
import type { CommerceModule } from "@mifanwy/framework"
import { eq, sql } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { startTestStore, type TestStore } from "./helpers.ts"

/** An add-on that knows nothing about carts, and that the cart knows nothing about. */
const giftWrap: CommerceModule = {
  name: "gift_wrap",
  setup(kernel) {
    const wrap: Customizer = {
      async check(_db, ref) { if (ref !== "red") throw new Error("no such paper") },
      async price(_db, lines) {
        const units = lines.reduce((n, l) => n + l.quantity, 0)
        return lines.map(() => ({ unit_price: units >= 10 ? 100 : 300, summary: "Gift wrap" }))
      },
    }
    kernel.services.pricing.registerCustomizer("gift_wrap", wrap)
  },
}

let s: TestStore
let n = 0
let tee: any
let black: string
let white: string
beforeAll(async () => { s = await startTestStore([giftWrap]) })
afterAll(() => s?.stop())
beforeEach(async () => {
  tee = await s.product(`tee-${++n}`)
  black = tee.variants.find((v: any) => v.sku.endsWith("BLACK-M")).id
  white = tee.variants.find((v: any) => v.sku.endsWith("WHITE-S")).id
})
const blackSku = () => `TEE-${n}-BLACK-M`

describe("catalog and prices", () => {
  it("makes every combination of options", () => {
    expect(tee.variants.map((v: any) => Object.values(v.options).join())).toEqual(["Black,S", "Black,M", "White,S", "White,M"])
  })

  it("hides drafts from shoppers", async () => {
    await s.admin("PATCH", `/products/${tee.id}`, { status: "draft" })
    expect((await s.store("GET", `/products/${tee.handle}`)).status).toBe(404)
    expect((await s.store("POST", "/quote", { items: [{ variant_id: black, quantity: 1 }] })).body.error.code).toBe("not_for_sale")
    const { body } = await s.store("GET", "/products")
    expect(body.products.map((p: any) => p.handle)).not.toContain(tee.handle)
  })

  it("does not show shoppers how much other orders hold", async () => {
    const { body } = await s.store("GET", `/products/${tee.handle}`)
    expect(body.product.variants[0].available).toBe(10)
    expect(body.product.variants[0]).not.toHaveProperty("reserved")
  })

  it("counts sizes and colours together for volume prices", async () => {
    await s.admin("PUT", `/products/${tee.id}/price`, { currency: "usd", amount: 1500, min_quantity: 10 })
    const below = await s.store("POST", "/quote", { items: [{ variant_id: black, quantity: 5 }, { variant_id: white, quantity: 4 }] })
    const at = await s.store("POST", "/quote", { items: [{ variant_id: black, quantity: 5 }, { variant_id: white, quantity: 5 }] })
    expect(below.body.subtotal).toBe(9 * 2000)
    expect(at.body.subtotal).toBe(10 * 1500)
  })

  it("replaces a price rule and does not add a second one", async () => {
    await s.admin("PUT", `/products/${tee.id}/price`, { currency: "usd", amount: 2500 })
    const { body } = await s.store("GET", `/products/${tee.handle}`)
    expect(body.product.variants[0].prices).toEqual([{ amount: 2500, min_quantity: 1 }])
  })

  it("lets an add-on price its own customization", async () => {
    const cart = await s.cartWith([{ variant_id: black, quantity: 4 }, { variant_id: white, quantity: 6 }], { type: "gift_wrap", ref: "red" })
    expect(cart.lines[0]).toMatchObject({ customization_unit_price: 100, customization_summary: "Gift wrap" })
    expect(cart.subtotal).toBe(10 * 2100)
  })
})

describe("cart", () => {
  it("merges the same item, and removes a line at quantity 0", async () => {
    let cart = await s.cartWith([{ variant_id: black, quantity: 1 }])
    cart = (await s.store("POST", `/carts/${cart.id}/lines`, { items: [{ variant_id: black, quantity: 2 }] })).body.cart
    expect(cart.lines).toHaveLength(1)
    expect(cart.lines[0].quantity).toBe(3)
    cart = (await s.store("PATCH", `/carts/${cart.id}/lines/${cart.lines[0].id}`, { quantity: 0 })).body.cart
    expect(cart.lines).toHaveLength(0)
  })

  it("refuses bad quantities and unknown items", async () => {
    const { body } = await s.store("POST", "/carts")
    const add = (item: object) => s.store("POST", `/carts/${body.cart.id}/lines`, { items: [item] })
    expect((await add({ variant_id: black, quantity: -1 })).status).toBe(400)
    expect((await add({ variant_id: black, quantity: 1.5 })).status).toBe(400)
    expect((await add({ variant_id: "nope", quantity: 1 })).status).toBe(404)
  })
})

describe("checkout", () => {
  it("makes a paid order and holds its stock", async () => {
    const cart = await s.cartWith([{ variant_id: black, quantity: 3 }])
    const { status, body } = await s.checkout(cart)
    expect(status).toBe(201)
    expect(body.order).toMatchObject({ status: "confirmed", payment_status: "paid", subtotal: 6000, shipping: 500, total: 6500 })
    expect(await s.stockOf(tee.id, blackSku())).toEqual([10, 3])
  })

  it("makes one order when the button is pressed twice", async () => {
    const cart = await s.cartWith([{ variant_id: black, quantity: 1 }])
    const results = await Promise.all([s.checkout(cart), s.checkout(cart), s.checkout(cart)])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409])
    expect(await s.stockOf(tee.id, blackSku())).toEqual([10, 1])
  })

  it("never sells more than there is, even to shoppers who order together", async () => {
    const carts = await Promise.all(Array.from({ length: 6 }, () => s.cartWith([{ variant_id: white, quantity: 1 }, { variant_id: black, quantity: 4 }])))
    const results = await Promise.all(carts.map((c) => s.checkout(c)))
    expect(results.filter((r) => r.status === 201)).toHaveLength(2)
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe("out_of_stock")
    expect(await s.stockOf(tee.id, blackSku())).toEqual([10, 8])
    expect(await s.stockOf(tee.id, `TEE-${n}-WHITE-S`)).toEqual([10, 2])
  })

  it("stops when the price changed since the shopper saw it", async () => {
    const cart = await s.cartWith([{ variant_id: black, quantity: 1 }])
    await s.admin("PUT", `/products/${tee.id}/price`, { currency: "usd", amount: 9900 })
    expect((await s.checkout(cart)).body.error.code).toBe("total_changed")
  })

  it("undoes everything when the gateway is down, and the shopper can try again", async () => {
    const cart = await s.cartWith([{ variant_id: black, quantity: 2 }])
    s.gateway.control.failStart = true
    expect((await s.checkout(cart, "gateway")).status).toBe(500)
    s.gateway.control.failStart = false
    expect(await s.stockOf(tee.id, blackSku())).toEqual([10, 0])
    expect((await s.checkout(cart)).status).toBe(201)
  })

  it("keeps the order as it was bought when the catalog changes", async () => {
    const { body } = await s.checkout(await s.cartWith([{ variant_id: black, quantity: 1 }]))
    await s.admin("PATCH", `/products/${tee.id}`, { title: "Renamed" })
    await s.admin("PUT", `/products/${tee.id}/price`, { currency: "usd", amount: 1 })
    const { order } = (await s.store("GET", `/orders/${body.order.id}`)).body
    expect(order.lines[0]).toMatchObject({ title: `tee-${n}`, unit_price: 2000 })
  })
})

describe("payment gateways", () => {
  const pay = async (quantity = 1) => {
    const cart = await s.cartWith([{ variant_id: black, quantity }])
    const { body } = await s.checkout(cart, "gateway")
    return { order: body.order, reference: `gw_${body.order.id}`, body, cart }
  }
  const status = async (id: string) => {
    const { order } = (await s.admin("GET", `/orders/${id}`)).body
    return [order.status, order.payment_status]
  }

  it("confirms only after the gateway says it was paid", async () => {
    const { order, reference, body } = await pay()
    expect(body.redirect_url).toBe("https://pay.example/1")
    expect(await status(order.id)).toEqual(["pending", "unpaid"])
    expect((await s.webhook({ reference, status: "paid", amount: order.total })).statusCode).toBe(200)
    expect((await s.webhook({ reference, status: "paid", amount: order.total })).statusCode).toBe(200)
    expect(await status(order.id)).toEqual(["confirmed", "paid"])
    const [{ count }] = (await s.db.execute(sql`select count(*)::int from event where name = 'order.confirmed' and payload->>'order_id' = ${order.id}`)).rows as any
    expect(count).toBe(1)
  })

  it("refuses a forged message and a wrong amount", async () => {
    const { order, reference } = await pay()
    expect((await s.webhook({ reference, status: "paid" }, "forged")).statusCode).toBe(401)
    expect((await s.webhook({ reference, status: "paid", amount: 1 })).statusCode).toBe(409)
    expect(await status(order.id)).toEqual(["pending", "unpaid"])
  })

  it("frees the stock and reopens the cart when nobody pays", async () => {
    const { order, cart } = await pay(2)
    await s.db.execute(sql`update "order" set created_at = now() - interval '2 hours' where id = ${order.id}`)
    await s.kernel.services.orders.expireUnpaid(60)
    expect(await status(order.id)).toEqual(["canceled", "unpaid"])
    expect(await s.stockOf(tee.id, blackSku())).toEqual([10, 0])
    expect((await s.checkout(cart)).status).toBe(201)
  })

  it("flags money that arrives after cancellation, and can refund it", async () => {
    const { order, reference } = await pay()
    await s.admin("POST", `/orders/${order.id}/cancel`)
    await s.webhook({ reference, status: "paid", amount: order.total })
    expect(await status(order.id)).toEqual(["canceled", "paid"])
    await s.admin("POST", `/orders/${order.id}/cancel`)
    expect(await status(order.id)).toEqual(["canceled", "refunded"])
    expect(s.gateway.calls.refund).toContain(reference)
  })

  it("does not cancel or refund a shipped order", async () => {
    const { order, reference } = await pay(2)
    await s.webhook({ reference, status: "paid", amount: order.total })
    expect((await s.admin("POST", `/orders/${order.id}/ship`, { tracking: "T1" })).body.order.status).toBe("shipped")
    expect((await s.admin("POST", `/orders/${order.id}/cancel`)).status).toBe(409)
    expect(s.gateway.calls.refund).not.toContain(reference)
    expect(await s.stockOf(tee.id, blackSku())).toEqual([8, 0])
  })
})

describe("B2B and vendors", () => {
  it("gives a company its own price and lets it pay by invoice", async () => {
    const { price_group } = (await s.admin("POST", "/price-groups", { name: "Wholesale" })).body
    const { company } = (await s.admin("POST", "/companies", { name: "School", price_group_id: price_group.id, payment_terms_days: 30 })).body
    await s.admin("PUT", `/products/${tee.id}/price`, { currency: "usd", amount: 1200, price_group_id: price_group.id })
    let cart = await s.cartWith([{ variant_id: black, quantity: 2 }])
    expect(cart.subtotal).toBe(4000)
    expect((await s.checkout(cart, "invoice")).body.error.code).toBe("unknown_payment_method")

    cart = (await s.admin("PUT", `/carts/${cart.id}/company`, { company_id: company.id })).body.cart
    expect(cart.subtotal).toBe(2400)
    const { body } = await s.checkout(cart, "invoice")
    expect(body.order).toMatchObject({ status: "confirmed", payment_status: "on_terms" })
    const days = (Date.parse(body.order.due_at) - Date.now()) / 864e5
    expect(days).toBeGreaterThan(29.9)
    expect((await s.admin("POST", `/orders/${body.order.id}/paid`)).body.order.payment_status).toBe("paid")
  })

  it("does not show the wholesale price to shoppers", async () => {
    const { price_group } = (await s.admin("POST", "/price-groups", { name: "Wholesale" })).body
    await s.admin("PUT", `/products/${tee.id}/price`, { currency: "usd", amount: 1, price_group_id: price_group.id })
    expect(JSON.stringify((await s.store("GET", `/products/${tee.handle}`)).body)).not.toContain('"amount":1,')
  })

  it("works out what each vendor is owed at the rate when it sold", async () => {
    const { vendor } = (await s.admin("POST", "/vendors", { name: "Inkers", handle: `inkers-${n}`, commission_bps: 1500 })).body
    await s.admin("PUT", `/products/${tee.id}/vendor`, { vendor_id: vendor.id })
    await s.checkout(await s.cartWith([{ variant_id: black, quantity: 3 }]))
    const { sales } = (await s.admin("GET", `/vendors/${vendor.id}/sales`)).body
    expect(sales).toEqual([{ currency: "usd", orders: 1, sales: 6000, commission: 900, owed: 5100 }])
  })
})

describe("marketing pages", () => {
  const block = (type: string, settings = {}) => ({ type, settings })
  const hero = (text = "Hello", button = {}) => ({
    type: "hero", settings: {}, blocks: [block("heading", { text }), block("button", { label: "Shop", ...button })],
  })
  const save = (sections: object[], slug = `page-${n}`) => s.admin("PUT", `/pages/${slug}`, { title: "Home", sections })
  const publish = (published = true) => s.admin("POST", `/pages/page-${n}/publish`, { published })
  const heading = async (query = "") => (await s.store("GET", `/pages/page-${n}${query}`)).body.page?.sections[0].blocks[0].settings.text

  it("keeps edits in a draft until they are published", async () => {
    const { page } = (await save([hero()])).body
    expect(await heading()).toBeUndefined()
    await publish()
    await save([hero("New")])
    expect(await heading()).toBe("Hello")
    expect(await heading(`?preview=${page.preview_token}`)).toBe("New")
    expect(await heading("?preview=guess")).toBe("Hello")
    await publish()
    expect(await heading()).toBe("New")
    await publish(false)
    expect((await s.store("GET", `/pages/page-${n}`)).status).toBe(404)
  })

  it("keeps ids when sections and blocks move, and gives copies their own", async () => {
    const [first, second] = (await save([hero("One"), hero("Two")])).body.page.draft.sections
    first.blocks.reverse()
    const { sections } = (await save([second, first, first])).body.page.draft
    expect(sections.slice(0, 2)).toEqual([second, first])
    const ids = sections.flatMap((x: any) => [x.id, ...x.blocks.map((b: any) => b.id)])
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("refuses unknown pieces, empty required settings, script links and too many blocks", async () => {
    const error = async (section: object) => (await save([section])).body.error
    expect((await error({ type: "script" })).code).toBe("unknown_section")
    expect((await error({ type: "faq", blocks: [block("button")] })).code).toBe("unknown_block")
    expect((await error(hero(" "))).message).toBe("Banner, Heading, Heading: This is empty")
    expect((await error(hero("Hi", { link: "javascript:alert(1)" }))).code).toBe("invalid_section")
    expect((await error({ type: "hero", blocks: Array(4).fill(block("button", { label: "Go" })) })).code).toBe("too_many_blocks")
    expect((await error({ type: "hero", blocks: Array(9).fill(block("text", { text: "Go" })) })).code).toBe("too_many_blocks")
  })

  it("lets a developer add a section type that sellers can use", async () => {
    s.kernel.services.content.registerSection({
      type: "countdown", label: "Sale countdown",
      fields: { ends: { type: "text", label: "Ends on", required: true }, loud: { type: "toggle", label: "Make it loud" } },
    })
    expect((await s.admin("GET", "/section-types")).body.section_types.map((t: any) => t.type)).toContain("countdown")
    const { page } = (await save([{ type: "countdown", settings: { ends: "2027-01-01", junk: 1 } }])).body
    expect(page.draft.sections[0].settings).toEqual({ ends: "2027-01-01", loud: false })

    // Pages published before a setting existed get its default.
    await publish()
    s.kernel.services.content.registerSection({
      type: "countdown", label: "Sale countdown",
      fields: { ends: { type: "text", label: "Ends on" }, note: { type: "text", label: "Note", default: "Hurry" } },
    })
    expect((await s.store("GET", `/pages/page-${n}`)).body.page.sections[0].settings).toMatchObject({ ends: "2027-01-01", note: "Hurry" })
  })

  it("keeps store-wide settings in a draft until they are published", async () => {
    const accent = async () => (await s.store("GET", "/site")).body.site?.settings.accent
    const blocks = [block("menu_link", { label: "Shop", link: "/products" })]
    await s.admin("PUT", "/site", { type: "site", settings: { name: "Plain", accent: "#112233" }, blocks })
    expect(await accent()).toBeUndefined()
    await s.admin("POST", "/site/publish")
    await s.admin("PUT", "/site", { type: "site", settings: { name: "Plain", accent: "#445566" }, blocks })
    expect(await accent()).toBe("#112233")
    expect((await s.admin("PUT", "/site", { type: "site", settings: { name: "Plain", accent: "red" } })).body.error.code).toBe("invalid_section")
  })
})

describe("images", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")
  const upload = (payload: Buffer, type = "image/png", token = s.token) =>
    s.app.inject({ method: "POST", url: "/admin/images", payload, headers: { "content-type": type, authorization: `Bearer ${token}` } })

  it("stores an upload as WebP and puts it on a product", async () => {
    const { url } = (await upload(png)).json()
    const image = await s.app.inject(url)
    expect(image.headers["content-type"]).toBe("image/webp")
    expect(image.rawPayload.subarray(8, 12).toString()).toBe("WEBP")
    await s.admin("PATCH", `/products/${tee.id}`, { images: [url] })
    expect((await s.cartWith([{ variant_id: black, quantity: 1 }])).lines[0].image).toBe(url)
  })

  it("refuses files that are not images, and other paths", async () => {
    expect((await upload(Buffer.from("<script>"))).json().error.code).toBe("bad_image")
    expect((await upload(png, "text/html")).statusCode).toBe(415)
    expect((await upload(png, "image/png", "nobody")).statusCode).toBe(401)
    expect((await s.app.inject("/images/..%2F.env")).statusCode).toBe(404)
  })
})

describe("sales channels", () => {
  it("records the channel, and a shop counter sells only its own stock", async () => {
    const { channels, locations, carts, stock } = schema
    const online = await s.cartWith([{ variant_id: black, quantity: 1 }])
    const { order } = (await s.checkout(online)).body
    expect((await s.admin("GET", `/orders/${order.id}`)).body.order.channel).toBe("Online store")

    await s.db.insert(locations).values({ id: `shop-${n}`, name: `Shop ${n}` })
    await s.db.insert(stock).values({ variant_id: black, location_id: `shop-${n}`, stocked: 1 })
    await s.db.insert(channels).values({ id: `pos-${n}`, name: `Counter ${n}`, kind: "pos", location_id: `shop-${n}` })
    const counterSale = async (quantity: number) => {
      const cart = await s.cartWith([{ variant_id: black, quantity }])
      await s.db.update(carts).set({ channel_id: `pos-${n}` }).where(eq(carts.id, cart.id))
      return s.checkout(cart)
    }
    expect((await counterSale(2)).status).toBe(409)
    expect((await counterSale(1)).status).toBe(201)
  })
})

describe("staff access", () => {
  it("keeps shoppers out of every admin route", async () => {
    const doc = (await s.app.inject("/openapi.json")).json()
    const admin = Object.entries<Record<string, unknown>>(doc.paths).filter(([p]) => p.startsWith("/admin") && !/sign-(in|out)$/.test(p))
    expect(admin.length).toBeGreaterThan(20)
    for (const [path, methods] of admin) {
      for (const method of Object.keys(methods)) {
        const res = await s.call(method.toUpperCase(), path.replace(/\{\w+\}/g, "x"), method === "get" ? undefined : {})
        expect(res.status, `${method} ${path}`).toBe(401)
      }
    }
  })

  it("lets production pick orders but not see sales or change prices", async () => {
    await s.admin("POST", "/staff", { email: `p${n}@shop.test`, password: "long-password", role: "production" })
    const { token } = (await s.call("POST", "/admin/sign-in", { email: `p${n}@shop.test`, password: "long-password" })).body
    expect((await s.admin("GET", "/warehouse", undefined, token)).status).toBe(200)
    expect((await s.admin("GET", "/orders", undefined, token)).status).toBe(403)
    expect((await s.admin("PUT", `/products/${tee.id}/price`, { currency: "usd", amount: 1 }, token)).status).toBe(403)
  })

  it("ends a session on sign-out, and gives the same answer for unknown emails", async () => {
    const { token } = (await s.call("POST", "/admin/sign-in", { email: "owner@shop.test", password: "long-password" })).body
    await s.admin("POST", "/sign-out", {}, token)
    expect((await s.admin("GET", "/me", undefined, token)).status).toBe(401)
    const a = await s.call("POST", "/admin/sign-in", { email: "owner@shop.test", password: "wrong" })
    const b = await s.call("POST", "/admin/sign-in", { email: "nobody@shop.test", password: "wrong" })
    expect(a.status).toBe(401)
    expect(a.body).toEqual(b.body)
  })
})

describe("warehouse add-on", () => {
  const look = async () => (await s.admin("GET", "/warehouse")).body
  const listFor = async (id: string) => (await look()).pick_lists.find((l: any) => l.order_id === id && l.status !== "canceled")
  const binTotal = async () =>
    (await look()).bins.flatMap((b: any) => b.stock).filter((x: any) => x.sku === blackSku())
      .reduce((t: number[], x: any) => [t[0]! + x.quantity, t[1]! + x.allocated], [0, 0])
  const fill = async (...amounts: number[]) => {
    for (const [i, quantity] of amounts.entries()) {
      const { bin } = (await s.admin("POST", "/warehouse/bins", { code: `B${n}-${i}` })).body
      expect((await s.admin("POST", "/warehouse/receive", { bin_id: bin.id, sku: blackSku(), quantity })).status).toBe(200)
    }
  }
  const buy = async (quantity: number) => {
    const { body } = await s.checkout(await s.cartWith([{ variant_id: black, quantity }]))
    await s.kernel.deliverEvents()
    return body.order.id as string
  }

  it("makes a pick list by itself, fullest bin first, and picks each line once", async () => {
    await fill(2, 5)
    expect(await s.stockOf(tee.id, blackSku())).toEqual([17, 0])
    const list = await listFor(await buy(6))
    expect(list.lines.map((l: any) => [l.bin_code, l.quantity])).toEqual([[`B${n}-0`, 1], [`B${n}-1`, 5]])
    await Promise.all(list.lines.flatMap((l: any) => [1, 2].map(() => s.admin("POST", `/warehouse/pick-lines/${l.id}/pick`))))
    expect(await binTotal()).toEqual([1, 0])
    expect((await listFor(list.order_id)).status).toBe("picked")
  })

  it("lists orders that wait because the bins are short", async () => {
    await fill(1)
    const id = await buy(3)
    expect(await listFor(id)).toBeUndefined()
    expect((await look()).waiting.map((w: any) => w.id)).toContain(id)
    expect(await binTotal()).toEqual([1, 0])
    expect((await s.admin("POST", "/warehouse/pick-lists", { order_id: id })).body.error.code).toBe("bins_short")
  })

  it("returns units when a half-picked order is canceled", async () => {
    await fill(2, 5)
    const id = await buy(7)
    const list = await listFor(id)
    await s.admin("POST", `/warehouse/pick-lines/${list.lines[0].id}/pick`)
    await s.admin("POST", `/orders/${id}/cancel`)
    await s.kernel.deliverEvents()
    expect(await binTotal()).toEqual([7, 0])
    expect(await s.stockOf(tee.id, blackSku())).toEqual([17, 0])
  })

  it("empties the bins when an order ships without being picked", async () => {
    await fill(5)
    const id = await buy(2)
    await s.admin("POST", `/orders/${id}/ship`, {})
    await s.kernel.deliverEvents()
    expect(await binTotal()).toEqual([3, 0])
  })
})

describe("events", () => {
  it("tries a failed handler again and does not lose the event", async () => {
    let tries = 0
    s.kernel.on("order.shipped", async () => { if (++tries === 1) throw new Error("printer offline") })
    const { body } = await s.checkout(await s.cartWith([{ variant_id: black, quantity: 1 }]))
    await s.admin("POST", `/orders/${body.order.id}/ship`, {})
    await s.kernel.deliverEvents()
    expect(tries).toBe(1)
    await s.db.execute("update event set next_attempt_at = now() where processed_at is null")
    await s.kernel.deliverEvents()
    expect(tries).toBe(2)
  })
})
