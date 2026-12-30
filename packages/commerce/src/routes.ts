import { CommerceError, type Kernel, newId, type Router } from "@mifanwy/framework"
import { z } from "zod"
import { SESSION_COOKIE } from "./auth.ts"
import { AddLines, MAX_QUANTITY } from "./cart.ts"
import { CreateProduct, SetPrice, UpdateProduct } from "./catalog.ts"
import { SavePage, SaveSection, Slug } from "./content.ts"
import { CreateDiscount, UpdateDiscount } from "./discounts.ts"
import { IMAGE_TYPES, MAX_IMAGE_BYTES } from "./images.ts"
import { Checkout, type Orders } from "./orders.ts"
import { CreateCompany, CreateVendor } from "./partners.ts"
import { shippingOptions } from "./schema.ts"

const Id = z.object({ id: z.string() })

/** An order without the shop's own details. */
function forShopper({ payments, cart_id: _c, discount_id: _d, lines, ...order }: Awaited<ReturnType<Orders["get"]>>) {
  return {
    ...order,
    /** Where to finish paying. Null when there is nothing left to pay online. */
    payment_url: order.status === "pending" ? (payments.find((p) => p.status === "pending")?.url ?? null) : null,
    lines: lines.map(({ commission_bps: _b, ...line }) => line),
  }
}

/** What any shopper may call. No cookies are used, so any frontend can call it. */
export function storeRoutes(app: Router, kernel: Kernel, options: { currency: string }) {
  const { catalog, carts, orders, content, payments, pricing } = kernel.services
  const tag = (summary: string, tags: string) => ({ summary, tags: [`Store: ${tags}`] })

  app.get("/store/products", { schema: tag("List products", "products") }, async () => ({
    products: await catalog.list({ published: true, currency: options.currency }),
  }))
  app.get(
    "/store/products/:handle",
    { schema: { ...tag("Get a product by its handle", "products"), params: z.object({ handle: z.string() }) } },
    async (req) => {
      const product = await catalog.get({ handle: req.params.handle }, options.currency)
      if (product.status !== "published") throw new CommerceError("not_found", "Product was not found", 404)
      return {
        product: {
          ...product,
          // Shoppers see what is left, not how much is held by other orders.
          variants: product.variants.map(({ stocked: _s, reserved: _r, ...v }) => v),
        },
      }
    }
  )
  app.post(
    "/store/quote",
    {
      schema: {
        ...tag("Price items without making a cart", "products"),
        body: z.object({
          items: AddLines.shape.items,
          customization: z.object({ type: z.string(), ref: z.string().optional(), spec: z.unknown() }).optional(),
        }),
      },
    },
    async (req) => {
      const { lines, subtotal } = await pricing.priceLines(
        kernel.db,
        req.body.items.map((i) => ({ ...i, customization: req.body.customization ?? null })),
        { currency: options.currency }
      )
      return {
        currency: options.currency,
        subtotal,
        lines: lines.map((l) => ({
          variant_id: l.variant_id, quantity: l.quantity, unit_price: l.unit_price,
          customization_unit_price: l.customization_unit_price, customization_summary: l.customization_summary, total: l.total,
        })),
      }
    }
  )

  app.post("/store/carts", { schema: tag("Start a cart", "cart") }, async (_req, reply) => {
    reply.status(201)
    return { cart: await carts.create(options.currency) }
  })
  app.get("/store/carts/:id", { schema: { ...tag("Get a cart", "cart"), params: Id } }, async (req) => ({
    cart: await carts.get(req.params.id),
  }))
  app.post(
    "/store/carts/:id/lines",
    { schema: { ...tag("Add items", "cart"), params: Id, body: AddLines } },
    async (req) => ({ cart: await carts.addLines(req.params.id, req.body) })
  )
  app.patch(
    "/store/carts/:id/lines/:lineId",
    {
      schema: {
        ...tag("Change a quantity. 0 removes the line", "cart"),
        params: Id.extend({ lineId: z.string() }),
        body: z.object({ quantity: z.number().int().min(0).max(MAX_QUANTITY) }),
      },
    },
    async (req) => ({ cart: await carts.setQuantity(req.params.id, req.params.lineId, req.body.quantity) })
  )
  app.post(
    "/store/carts/:id/discount",
    { schema: { ...tag("Use a discount code. Null takes it off", "cart"), params: Id, body: z.object({ code: z.string().max(60).nullable() }) } },
    async (req) => ({ cart: await carts.setDiscount(req.params.id, req.body.code) })
  )
  app.get(
    "/store/carts/:id/checkout-options",
    { schema: { ...tag("List delivery and payment options", "checkout"), params: Id } },
    async (req) => {
      const cart = await carts.get(req.params.id)
      return {
        shipping: await carts.shippingFor(cart),
        payment: payments
          .availableFor({ currency: cart.currency, subtotal: cart.items_total, payment_terms_days: cart.company?.payment_terms_days ?? null })
          .map(({ code, name }) => ({ code, name })),
      }
    }
  )
  app.post(
    "/store/carts/:id/checkout",
    { schema: { ...tag("Place the order", "checkout"), params: Id, body: Checkout } },
    async (req, reply) => {
      reply.status(201)
      const { order, redirect_url } = await orders.checkout(req.params.id, req.body)
      return { order: forShopper(order), redirect_url }
    }
  )
  app.get(
    "/store/orders/:id",
    { schema: { ...tag("Get an order by its secret id", "checkout"), params: Id } },
    async (req) => ({ order: forShopper(await orders.get(req.params.id)) })
  )
  app.post(
    "/store/orders/:id/check-payment",
    { schema: { ...tag("Ask the gateway whether the order was paid", "checkout"), params: Id } },
    async (req) => ({ order: forShopper(await orders.checkPayments(req.params.id)) })
  )
  app.post(
    "/store/orders/:id/abandon",
    { schema: { ...tag("Give up on paying, and get the cart back", "checkout"), params: Id } },
    async (req) => ({ order: forShopper(await orders.abandon(req.params.id)) })
  )

  app.get(
    "/store/pages/:slug",
    { schema: { ...tag("Get a marketing page", "pages"), params: z.object({ slug: z.string() }), querystring: z.object({ preview: z.string().optional() }) } },
    async (req) => ({ page: await content.getForStore(req.params.slug, req.query.preview) })
  )

  app.get("/store/site", { schema: tag("Get store-wide settings, such as name, colours and menu", "pages") }, async () => ({
    site: await content.getSiteForStore(),
  }))
  app.get(
    "/images/:name",
    { schema: { hide: true, params: z.object({ name: z.string() }) } },
    async (req, reply) => {
      const image = await kernel.services.images.read(req.params.name)
      if (!image) throw new CommerceError("not_found", "Image was not found", 404)
      // The name changes with every upload, so browsers may keep it for good.
      return reply
        .header("content-type", "image/webp")
        .header("cache-control", "public, max-age=31536000, immutable")
        .header("cross-origin-resource-policy", "cross-origin")
        .send(image)
    }
  )

  // Gateways sign the exact bytes they send, so this route must not parse the body first.
  app.register(async (scope) => {
    scope.removeAllContentTypeParsers()
    scope.addContentTypeParser("*", { parseAs: "buffer" }, (_req, body, done) => done(null, body))
    scope.post<{ Params: { provider: string }; Body: Buffer }>(
      "/webhooks/payments/:provider",
      { schema: { hide: true } as object },
      async (req) => {
        await orders.receiveWebhook(req.params.provider, req.body ?? Buffer.alloc(0), req.headers)
        return { received: true }
      }
    )
  })
}

/** What staff may call. Every route names the permission it needs. */
export function adminRoutes(app: Router, kernel: Kernel, options: { currency: string; secureCookies: boolean; storefrontUrl: string | null }) {
  const { auth, catalog, inventory, orders, carts, content, partners, discounts } = kernel.services
  const tag = (summary: string, tags: string) => ({ summary, tags: [`Admin: ${tags}`] })
  const cookie = { path: "/", httpOnly: true, sameSite: "strict", secure: options.secureCookies } as const

  app.post(
    "/admin/sign-in",
    {
      schema: { ...tag("Sign in", "staff"), body: z.object({ email: z.string().max(200), password: z.string().max(200) }) },
      config: { rateLimit: { max: 10, timeWindow: "5 minutes" } },
    },
    async (req, reply) => {
      const { token, max_age, staff } = await auth.signIn(req.body.email, req.body.password)
      reply.setCookie(SESSION_COOKIE, token, { ...cookie, maxAge: max_age })
      return { staff, token }
    }
  )
  app.post("/admin/sign-out", { schema: tag("Sign out", "staff") }, async (req, reply) => {
    const token = auth.token(req)
    if (token) await auth.signOut(token)
    reply.clearCookie(SESSION_COOKIE, cookie)
    return { signed_out: true }
  })
  app.get("/admin/me", { schema: tag("Who is signed in", "staff"), onRequest: auth.require() }, async (req) => ({
    staff: await auth.whoIs(req), currency: options.currency, storefront_url: options.storefrontUrl,
  }))
  app.post(
    "/admin/staff",
    {
      schema: {
        ...tag("Add a staff member", "staff"),
        body: z.object({
          email: z.email(), password: z.string().min(10).max(200), role: z.enum(["owner", "manager", "production"]),
        }),
      },
      onRequest: auth.require("staff"),
    },
    async (req, reply) => {
      reply.status(201)
      return { staff: await auth.createStaff(req.body.email, req.body.password, req.body.role) }
    }
  )

  const catalogOnly = { onRequest: auth.require("catalog") }
  app.get("/admin/products", { ...catalogOnly, schema: tag("List products", "catalog") }, async () => ({
    products: await catalog.list({ published: false, currency: options.currency }),
  }))
  app.post("/admin/products", { ...catalogOnly, schema: { ...tag("Create a product", "catalog"), body: CreateProduct } }, async (req, reply) => {
    reply.status(201)
    return { product: await catalog.createProduct(req.body) }
  })
  app.get("/admin/products/:id", { ...catalogOnly, schema: { ...tag("Get a product", "catalog"), params: Id } }, async (req) => ({
    product: await catalog.get({ id: req.params.id }, options.currency),
  }))
  app.patch("/admin/products/:id", { ...catalogOnly, schema: { ...tag("Change a product", "catalog"), params: Id, body: UpdateProduct } }, async (req) => ({
    product: await catalog.updateProduct(req.params.id, req.body),
  }))
  app.put("/admin/products/:id/price", { ...catalogOnly, schema: { ...tag("Set a price for all variants", "catalog"), params: Id, body: SetPrice } }, async (req) => {
    await catalog.setProductPrice(req.params.id, req.body)
    return { product: await catalog.get({ id: req.params.id }, options.currency) }
  })
  app.put("/admin/variants/:id/price", { ...catalogOnly, schema: { ...tag("Set one variant's price", "catalog"), params: Id, body: SetPrice } }, async (req) => {
    await catalog.setVariantPrice(req.params.id, req.body)
    return { saved: true }
  })
  app.put(
    "/admin/variants/:id/stock",
    { ...catalogOnly, schema: { ...tag("Set counted stock", "catalog"), params: Id, body: z.object({ stocked: z.number().int().min(0).max(10_000_000) }) } },
    async (req) => {
      const location = await catalog.defaultLocation(kernel.db)
      return { stock: await inventory.setStock(kernel.db, req.params.id, location.id, req.body.stocked) }
    }
  )
  app.post(
    "/admin/shipping-options",
    {
      ...catalogOnly,
      schema: {
        ...tag("Add a delivery option", "catalog"),
        body: z.object({
          name: z.string().trim().min(1).max(100), description: z.string().max(300).default(""),
          amount: z.number().int().min(0), free_from: z.number().int().min(0).nullable().default(null),
        }),
      },
    },
    async (req, reply) => {
      reply.status(201)
      const [option] = await kernel.db.insert(shippingOptions)
        .values({ id: newId("ship"), currency: options.currency, ...req.body }).returning()
      return { shipping_option: option }
    }
  )

  app.get("/admin/discounts", { ...catalogOnly, schema: tag("List discount codes and their use", "discounts") }, async () => ({ discounts: await discounts.list() }))
  app.post("/admin/discounts", { ...catalogOnly, schema: { ...tag("Make a discount code", "discounts"), body: CreateDiscount } }, async (req, reply) => {
    reply.status(201)
    return { discount: await discounts.create(options.currency, req.body) }
  })
  app.patch("/admin/discounts/:id", { ...catalogOnly, schema: { ...tag("Change a code's limits, or turn it off", "discounts"), params: Id, body: UpdateDiscount } }, async (req) => ({
    discount: await discounts.update(req.params.id, req.body),
  }))

  const ordersOnly = { onRequest: auth.require("orders") }
  app.get("/admin/orders", { ...ordersOnly, schema: tag("List orders", "orders") }, async () => ({ orders: await orders.list() }))
  app.get("/admin/orders/:id", { ...ordersOnly, schema: { ...tag("Get an order", "orders"), params: Id } }, async (req) => ({ order: await orders.get(req.params.id) }))
  app.post("/admin/orders/:id/cancel", { ...ordersOnly, schema: { ...tag("Cancel and refund", "orders"), params: Id } }, async (req) => ({ order: await orders.cancel(req.params.id) }))
  app.post(
    "/admin/orders/:id/ship",
    { ...ordersOnly, schema: { ...tag("Mark as shipped", "orders"), params: Id, body: z.object({ tracking: z.string().trim().max(100).nullable().default(null) }) } },
    async (req) => ({ order: await orders.ship(req.params.id, req.body.tracking) })
  )
  app.post("/admin/orders/:id/paid", { ...ordersOnly, schema: { ...tag("Record a paid invoice or collected cash", "orders"), params: Id } }, async (req) => ({ order: await orders.markPaid(req.params.id) }))
  app.post(
    "/admin/orders/:id/returned",
    { ...ordersOnly, schema: { ...tag("Record a refused cash parcel", "orders"), params: Id, body: z.object({ restock: z.boolean() }) } },
    async (req) => ({ order: await orders.markReturned(req.params.id, req.body.restock) })
  )

  const partnersOnly = { onRequest: auth.require("partners") }
  app.get("/admin/price-groups", { ...partnersOnly, schema: tag("List price groups", "B2B") }, async () => ({ price_groups: await partners.listPriceGroups() }))
  app.post("/admin/price-groups", { ...partnersOnly, schema: { ...tag("Add a price group", "B2B"), body: z.object({ name: z.string().trim().min(1).max(100) }) } }, async (req) => ({ price_group: await partners.createPriceGroup(req.body.name) }))
  app.get("/admin/companies", { ...partnersOnly, schema: tag("List companies", "B2B") }, async () => ({ companies: await partners.listCompanies() }))
  app.post("/admin/companies", { ...partnersOnly, schema: { ...tag("Add a company", "B2B"), body: CreateCompany } }, async (req, reply) => {
    reply.status(201)
    return { company: await partners.createCompany(req.body) }
  })
  app.put(
    "/admin/carts/:id/company",
    { ...partnersOnly, schema: { ...tag("Give a cart a company's prices and terms", "B2B"), params: Id, body: z.object({ company_id: z.string().nullable() }) } },
    async (req) => ({ cart: await carts.setCompany(req.params.id, req.body.company_id) })
  )
  app.get("/admin/vendors", { ...partnersOnly, schema: tag("List vendors", "multi-vendor") }, async () => ({ vendors: await partners.listVendors() }))
  app.post("/admin/vendors", { ...partnersOnly, schema: { ...tag("Add a vendor", "multi-vendor"), body: CreateVendor } }, async (req, reply) => {
    reply.status(201)
    return { vendor: await partners.createVendor(req.body) }
  })
  app.get("/admin/vendors/:id/sales", { ...partnersOnly, schema: { ...tag("What a vendor sold and is owed", "multi-vendor"), params: Id } }, async (req) => ({ sales: await orders.vendorSales(req.params.id) }))
  app.put(
    "/admin/products/:id/vendor",
    { ...partnersOnly, schema: { ...tag("Set who sells a product", "multi-vendor"), params: Id, body: z.object({ vendor_id: z.string().nullable() }) } },
    async (req) => ({ product: await partners.setProductVendor(req.params.id, req.body.vendor_id) })
  )

  const contentOnly = { onRequest: auth.require("content") }
  const BySlug = z.object({ slug: Slug })
  app.get("/admin/pages", { ...contentOnly, schema: tag("List pages", "pages") }, async () => ({ pages: await content.list() }))
  app.get("/admin/pages/:slug", { ...contentOnly, schema: { ...tag("Get a page, drafts included", "pages"), params: BySlug } }, async (req) => ({ page: await content.getForStaff(req.params.slug) }))
  app.put("/admin/pages/:slug", { ...contentOnly, schema: { ...tag("Save a page as a draft", "pages"), params: BySlug, body: SavePage } }, async (req) => ({ page: await content.save(req.params.slug, req.body) }))
  app.post(
    "/admin/pages/:slug/publish",
    { ...contentOnly, schema: { ...tag("Publish the draft, or take the page down", "pages"), params: BySlug, body: z.object({ published: z.boolean() }) } },
    async (req) => ({ page: await content.setPublished(req.params.slug, req.body.published) })
  )
  app.get("/admin/section-types", { ...contentOnly, schema: tag("List section types and their settings", "pages") }, async () => content.definitions())
  app.get("/admin/site", { ...contentOnly, schema: tag("Get store-wide settings, draft and published", "pages") }, async () => ({ site: await content.getSite() }))
  app.put("/admin/site", { ...contentOnly, schema: { ...tag("Save store-wide settings as a draft", "pages"), body: SaveSection } }, async (req) => ({ site: await content.saveSite(req.body) }))
  app.post("/admin/site/publish", { ...contentOnly, schema: tag("Publish store-wide settings", "pages") }, async () => ({ site: await content.publishSite() }))
  app.register(async (scope) => {
    scope.addContentTypeParser(IMAGE_TYPES, { parseAs: "buffer", bodyLimit: MAX_IMAGE_BYTES }, (_req, body, done) => done(null, body))
    scope.post<{ Body: Buffer }>(
      "/admin/images",
      { onRequest: auth.requireAny(["content", "catalog"]), schema: tag("Upload an image. Send the file itself as the body", "pages") as object },
      async (req, reply) => {
        if (!Buffer.isBuffer(req.body)) throw new CommerceError("bad_image", "Send a JPG, PNG, WebP or AVIF file")
        reply.status(201)
        return { url: await kernel.services.images.upload(req.body) }
      }
    )
  })
  app.delete("/admin/pages/:slug", { ...contentOnly, schema: { ...tag("Delete a page", "pages"), params: BySlug } }, async (req) => {
    await content.remove(req.params.slug)
    return { deleted: true }
  })
}
