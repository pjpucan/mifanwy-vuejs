import { CommerceError, conflict, type Db, type Kernel, newId, notFound } from "@mifanwy/framework"
import { and, asc, eq, sql } from "drizzle-orm"
import { z } from "zod"
import { cartLines, carts, channels, companies, type Customization, products, shippingOptions, variants } from "./schema.ts"

export const MAX_QUANTITY = 10_000

export const AddLines = z.object({
  items: z
    .array(z.object({ variant_id: z.string(), quantity: z.number().int().min(1).max(MAX_QUANTITY) }))
    .min(1)
    .max(200),
  customization: z.object({ type: z.string(), ref: z.string() }).optional(),
})

export class Carts {
  #kernel: Kernel
  constructor(kernel: Kernel) {
    this.#kernel = kernel
  }

  async create(currency: string) {
    const channel = await this.onlineChannel()
    const [cart] = await this.#kernel.db.insert(carts).values({ id: newId("cart"), currency, channel_id: channel.id }).returning()
    return this.get(cart!.id)
  }

  /** The website's own sales channel. Made the first time it is needed. */
  async onlineChannel() {
    const db = this.#kernel.db
    const find = () => db.select().from(channels).where(eq(channels.name, "Online store"))
    const [found] = await find()
    if (found) return found
    await db.insert(channels).values({ id: newId("chan"), name: "Online store", kind: "online" }).onConflictDoNothing()
    return (await find())[0]!
  }

  /** The cart with current prices. Nothing priced is stored, so a cart never goes stale. */
  async get(id: string, db: Db = this.#kernel.db) {
    const [found] = await db
      .select({ cart: carts, company: companies })
      .from(carts)
      .leftJoin(companies, eq(companies.id, carts.company_id))
      .where(eq(carts.id, id))
    if (!found) throw notFound("Cart")
    const saved = await db.select().from(cartLines).where(eq(cartLines.cart_id, id)).orderBy(asc(cartLines.created_at), asc(cartLines.id))
    const { lines, subtotal } = await this.#kernel.services.pricing.priceLines(db, saved, {
      currency: found.cart.currency,
      priceGroupId: found.company?.price_group_id,
      // A product taken off sale stays visible here. Checkout refuses it.
      publishedOnly: false,
    })
    const { discount, discount_problem } = await this.#kernel.services.discounts.forCart(db, { ...found.cart, subtotal, company: found.company })
    return {
      ...found.cart,
      company: found.company && {
        id: found.company.id, name: found.company.name, payment_terms_days: found.company.payment_terms_days,
      },
      subtotal,
      discount,
      /** Why the code on this cart does nothing right now. */
      discount_problem,
      /** What the items cost after the discount. Delivery comes on top. */
      items_total: subtotal - (discount?.amount ?? 0),
      lines: lines.map((l, i) => ({
        id: saved[i]!.id,
        variant_id: l.variant_id,
        product_id: l.product.id,
        handle: l.product.handle,
        image: l.product.images[0] ?? null,
        title: l.product.title,
        for_sale: l.product.status === "published",
        vendor_id: l.product.vendor_id,
        sku: l.variant.sku,
        options: l.variant.options,
        quantity: l.quantity,
        unit_price: l.unit_price,
        customization: saved[i]!.customization,
        customization_unit_price: l.customization_unit_price,
        customization_summary: l.customization_summary,
        total: l.total,
      })),
    }
  }

  async addLines(cartId: string, input: z.output<typeof AddLines>) {
    await this.#change(cartId, async (tx) => {
      const customization: Customization | null = input.customization ?? null
      for (const item of input.items) {
        const [variant] = await tx
          .select({ id: variants.id, product_id: variants.product_id, status: products.status })
          .from(variants)
          .innerJoin(products, eq(products.id, variants.product_id))
          .where(eq(variants.id, item.variant_id))
        if (!variant || variant.status !== "published") throw notFound("Variant")
        if (customization) {
          await this.#kernel.services.pricing
            .customizer(customization.type)
            .check(tx, customization.ref, variant.product_id)
        }
        const [same] = await tx
          .update(cartLines)
          .set({ quantity: sql`least(${cartLines.quantity} + ${item.quantity}, ${MAX_QUANTITY})` })
          .where(
            and(
              eq(cartLines.cart_id, cartId),
              eq(cartLines.variant_id, item.variant_id),
              customization
                ? sql`${cartLines.customization} = ${JSON.stringify(customization)}::jsonb`
                : sql`${cartLines.customization} is null`
            )
          )
          .returning()
        if (!same) {
          await tx.insert(cartLines).values({ id: newId("line"), cart_id: cartId, ...item, customization })
        }
      }
    })
    return this.get(cartId)
  }

  /** A quantity of 0 removes the line. */
  async setQuantity(cartId: string, lineId: string, quantity: number) {
    await this.#change(cartId, async (tx) => {
      const where = and(eq(cartLines.cart_id, cartId), eq(cartLines.id, lineId))
      const [line] = quantity
        ? await tx.update(cartLines).set({ quantity }).where(where).returning()
        : await tx.delete(cartLines).where(where).returning()
      if (!line) throw notFound("Cart line")
    })
    return this.get(cartId)
  }

  async setCompany(cartId: string, companyId: string | null) {
    if (companyId) {
      const [company] = await this.#kernel.db.select().from(companies).where(eq(companies.id, companyId))
      if (!company) throw notFound("Company")
    }
    await this.#change(cartId, async (tx) => {
      await tx.update(carts).set({ company_id: companyId }).where(eq(carts.id, cartId))
    })
    return this.get(cartId)
  }

  /** Null takes the code off again. */
  async setDiscount(cartId: string, code: string | null) {
    const found = code === null ? null : await this.#kernel.services.discounts.find(code, await this.get(cartId))
    await this.#change(cartId, async (tx) => {
      await tx.update(carts).set({ discount_id: found?.id ?? null }).where(eq(carts.id, cartId))
    })
    return this.get(cartId)
  }

  /** Locks the cart, so a change cannot slip in while it is being ordered. */
  async lockOpen(tx: Db, cartId: string) {
    const [cart] = await tx.select().from(carts).where(eq(carts.id, cartId)).for("update")
    if (!cart) throw notFound("Cart")
    if (cart.status !== "open") throw conflict("cart_completed", "This cart was already ordered")
  }

  async #change(cartId: string, work: (tx: Db) => Promise<void>) {
    await this.#kernel.db.transaction(async (tx) => {
      await this.lockOpen(tx, cartId)
      await work(tx)
      await tx.update(carts).set({ updated_at: sql`now()` }).where(eq(carts.id, cartId))
    })
  }

  async shippingFor(cart: { currency: string; items_total: number; discount: { free_shipping: boolean } | null }, db: Db = this.#kernel.db) {
    const rows = await db
      .select()
      .from(shippingOptions)
      .where(and(eq(shippingOptions.currency, cart.currency), eq(shippingOptions.active, true)))
      .orderBy(asc(shippingOptions.amount))
    return rows.map((o) => ({
      id: o.id, name: o.name, description: o.description,
      amount: cart.discount?.free_shipping || (o.free_from !== null && cart.items_total >= o.free_from) ? 0 : o.amount,
    }))
  }

  requireLines(lines: { for_sale: boolean; title: string }[]) {
    if (!lines.length) throw new CommerceError("empty_cart", "Your cart is empty")
    const gone = lines.find((l) => !l.for_sale)
    if (gone) throw conflict("not_for_sale", `${gone.title} is no longer for sale. Remove it to continue.`)
  }
}
