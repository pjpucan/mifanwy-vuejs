import { CommerceError, conflict, type Db, type Kernel, newId, notFound, runWorkflow } from "@mifanwy/framework"
import { and, asc, desc, eq, inArray, lt, ne, sql } from "drizzle-orm"
import { z } from "zod"
import { nothingToPay, type PaymentResult, type WebhookResult } from "./payments.ts"
import { carts, channels, orderLines, orders, payments, vendors } from "./schema.ts"

export const Address = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(40).optional(),
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100),
  region: z.string().trim().max(100).optional(),
  postal_code: z.string().trim().min(1).max(20),
  country: z.string().trim().length(2).toUpperCase(),
})

export const Checkout = z.object({
  email: z.email().max(200),
  shipping_address: Address,
  shipping_option_id: z.string(),
  payment_method: z.string(),
  /** The total the shopper saw. Checkout stops if prices changed since. */
  expected_total: z.number().int().min(0),
  return_url: z.url({ protocol: /^https?$/ }).optional(),
})

type Order = typeof orders.$inferSelect

declare module "@mifanwy/framework" {
  interface Events {
    /** Paid, or accepted on invoice terms. Work on the order can start. */
    "order.confirmed": { order_id: string }
    /** `was_confirmed` is false when the order ended before anyone paid. */
    "order.canceled": { order_id: string; was_confirmed: boolean }
    "order.shipped": { order_id: string }
    /** A cash parcel came back unpaid. */
    "order.returned": { order_id: string }
    /** Money arrived for an order that was already canceled. It needs a refund. */
    "payment.after_cancel": { order_id: string }
  }
}

export class Orders {
  #kernel: Kernel
  constructor(kernel: Kernel) {
    this.#kernel = kernel
  }

  /**
   * Turns a cart into an order. The gateway call sits between two transactions, because a
   * database transaction must not stay open while waiting for another company's server.
   */
  async checkout(cartId: string, input: z.output<typeof Checkout>) {
    const { db, services } = this.#kernel
    let provider = services.payments.get(input.payment_method)
    const state: { order?: Order; terms: number | null; payment?: PaymentResult } = { terms: null }

    await runWorkflow("checkout", state, [
      {
        name: "create the order and hold its stock",
        run: async () => {
          state.order = await db.transaction(async (tx) => {
            await services.carts.lockOpen(tx, cartId)
            await services.discounts.lockForOrder(tx, cartId, input.email)
            const cart = await services.carts.get(cartId, tx)
            services.carts.requireLines(cart.lines)
            state.terms = cart.company?.payment_terms_days ?? null
            const allowed = services.payments.availableFor({ currency: cart.currency, subtotal: cart.items_total, payment_terms_days: state.terms })
            if (!allowed.includes(provider)) {
              throw new CommerceError("unknown_payment_method", "That payment method is not available")
            }
            const shipping = (await services.carts.shippingFor(cart, tx)).find(
              (o) => o.id === input.shipping_option_id
            )
            if (!shipping) throw new CommerceError("unknown_shipping", "Choose a delivery option")
            const total = cart.items_total + shipping.amount
            if (total > 2_147_483_647) throw new CommerceError("order_too_large", "This order is too large to place online")
            if (total !== input.expected_total) {
              throw conflict("total_changed", "The total has changed. Check the new amount and try again.")
            }

            if (total === 0) provider = nothingToPay

            const [order] = await tx
              .insert(orders)
              .values({
                id: newId("order"), cart_id: cartId, channel_id: cart.channel_id, email: input.email, company_id: cart.company?.id,
                shipping_address: input.shipping_address, shipping_name: shipping.name,
                currency: cart.currency, subtotal: cart.subtotal, shipping: shipping.amount,
                ...(cart.discount && { discount_id: cart.discount_id, discount_code: cart.discount.code, discount: cart.discount.amount }), total,
              })
              .returning()
            const vendorIds = [...new Set(cart.lines.flatMap((l) => l.vendor_id ?? []))]
            const sellers = vendorIds.length
              ? await tx.select().from(vendors).where(inArray(vendors.id, vendorIds))
              : []
            const lines = cart.lines.map((l) => ({
              id: newId("oline"), order_id: order!.id, variant_id: l.variant_id, vendor_id: l.vendor_id,
              commission_bps: sellers.find((v) => v.id === l.vendor_id)?.commission_bps ?? 0,
              title: l.title, sku: l.sku, options: l.options, quantity: l.quantity, unit_price: l.unit_price,
              customization: l.customization, customization_unit_price: l.customization_unit_price,
              customization_summary: l.customization_summary, total: l.total,
            }))
            await tx.insert(orderLines).values(lines)
            const [channel] = await tx.select().from(channels).where(eq(channels.id, cart.channel_id))
            await services.inventory.reserve(tx, lines.map((l) => ({ ...l, order_line_id: l.id })), channel!.location_id)
            await tx.update(carts).set({ status: "completed" }).where(eq(carts.id, cartId))
            return order!
          })
        },
        undo: async () => {
          await db.transaction((tx) => this.#cancel(tx, state.order!.id))
        },
      },
      {
        name: "start the payment",
        run: async () => {
          const order = state.order!
          state.payment = await provider.start({
            idempotency_key: order.id, order_id: order.id, order_number: order.number, amount: order.total,
            currency: order.currency, email: input.email, phone: input.shipping_address.phone, payment_terms_days: state.terms, return_url: input.return_url,
          })
        },
        undo: () => {
          const { reference, status } = state.payment!
          return status === "paid" ? provider.refund(reference, state.order!.total) : provider.cancel(reference)
        },
      },
      {
        name: "record the payment",
        run: async () => {
          const { reference, status, redirect_url } = state.payment!
          const order = state.order!
          await db.transaction(async (tx) => {
            await tx.insert(payments).values({
              id: newId("pay"), order_id: order.id, provider: provider.code, reference, amount: order.total, status, url: redirect_url,
            })
            if (status !== "pending") await this.#confirm(tx, order.id, status, state.terms)
          })
        },
      },
    ])
    return { order: await this.get(state.order!.id), redirect_url: state.payment!.redirect_url ?? null }
  }

  async #confirm(tx: Db, orderId: string, payment: "paid" | "on_terms" | "on_delivery", terms: number | null) {
    const [order] = await tx
      .update(orders)
      .set({
        status: "confirmed", payment_status: payment,
        due_at: payment === "on_terms" ? sql`now() + make_interval(days => ${terms ?? 0})` : null,
      })
      .where(and(eq(orders.id, orderId), eq(orders.status, "pending")))
      .returning()
    if (order) await this.#kernel.emit(tx, "order.confirmed", { order_id: orderId })
    return order
  }

  async #cancel(tx: Db, orderId: string) {
    const order = await this.#lock(tx, orderId)
    if (order.status === "shipped") throw conflict("already_shipped", "This order has already shipped")
    if (order.status === "canceled") return
    await tx.update(orders).set({ status: "canceled" }).where(eq(orders.id, orderId))
    // Nobody paid yet, so the shopper gets the cart back and can try another way to pay.
    if (order.status === "pending" && order.cart_id) {
      await tx.update(carts).set({ status: "open" }).where(eq(carts.id, order.cart_id))
    }
    await this.#kernel.services.inventory.settle(tx, orderId, "release")
    await this.#kernel.emit(tx, "order.canceled", { order_id: orderId, was_confirmed: order.status === "confirmed" })
  }

  /** Handles a gateway's message. The same message can arrive twice without harm. */
  async receiveWebhook(providerCode: string, rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
    const provider = this.#kernel.services.payments.get(providerCode)
    if (!provider.webhook) throw notFound("Webhook")
    const result = await provider.webhook(rawBody, headers)
    if (result) await this.#record(providerCode, result)
  }

  /** Asks the gateway about payments that still wait, and records the answer. */
  async checkPayments(orderId: string) {
    for (const payment of (await this.get(orderId)).payments) {
      if (payment.status !== "pending") continue
      const result = await this.#kernel.services.payments.get(payment.provider).check?.(payment.reference)
      if (result) await this.#record(payment.provider, result)
    }
    return this.get(orderId)
  }

  /** The shopper gives up on paying. The cart opens again, so another way to pay can be chosen. */
  async abandon(orderId: string) {
    const order = await this.checkPayments(orderId)
    if (order.status === "canceled") return order
    if (order.status !== "pending") throw conflict("already_confirmed", "This order is already confirmed")
    try {
      await this.#closePayments(order.payments)
    } catch (error) {
      console.error(`Could not close the payment of order ${orderId}:`, error)
      throw conflict("payment_in_progress", "A payment for this order is still in progress. Try again in a few minutes.")
    }
    // Locked and checked again, because the shopper may have paid a moment ago.
    await this.#kernel.db.transaction(async (tx) => {
      const { status } = await this.#lock(tx, orderId)
      if (status !== "pending" && status !== "canceled") throw conflict("already_confirmed", "This order is already confirmed")
      await this.#cancel(tx, orderId)
    })
    return this.cancel(orderId)
  }

  async #closePayments(list: { provider: string; reference: string; status: string }[]) {
    for (const p of list) {
      if (p.status === "pending") await this.#kernel.services.payments.get(p.provider).cancel(p.reference)
    }
  }

  async #record(providerCode: string, result: NonNullable<WebhookResult>) {
    await this.#kernel.db.transaction(async (tx) => {
      const [found] = await tx
        .select({ order_id: payments.order_id })
        .from(payments)
        .where(and(eq(payments.provider, providerCode), eq(payments.reference, result.reference)))
      // A 404 makes the gateway retry, which covers a message that beats our own record.
      if (!found) throw notFound("Payment")
      // The order is always locked before its payment, here and in cancel, to avoid deadlocks.
      const order = await this.#lock(tx, found.order_id)
      const [payment] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.provider, providerCode), eq(payments.reference, result.reference)))
        .for("update")
      if (!payment || payment.status === "paid" || payment.status === "refunded") return
      if (result.status === "failed") {
        await tx.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id))
        return
      }
      if (result.amount !== undefined && result.amount !== payment.amount) {
        throw conflict("wrong_amount", `Expected ${payment.amount} but the gateway reported ${result.amount}`)
      }
      await tx.update(payments).set({ status: "paid" }).where(eq(payments.id, payment.id))
      if (order.status === "canceled") {
        await tx.update(orders).set({ payment_status: "paid" }).where(eq(orders.id, order.id))
        await this.#kernel.emit(tx, "payment.after_cancel", { order_id: order.id })
      } else {
        await this.#confirm(tx, order.id, "paid", null)
      }
    })
  }

  async #lock(tx: Db, orderId: string) {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update")
    if (!order) throw notFound("Order")
    return order
  }

  /** Cancels an order that has not shipped, and refunds it if it was paid. */
  async cancel(orderId: string) {
    const { db, services } = this.#kernel
    await db.transaction((tx) => this.#cancel(tx, orderId))
    // Stock is back and the order is closed even if the refund fails. Calling cancel again
    // retries the refund, and gateways ignore a repeat for the same reference.
    for (const payment of (await this.get(orderId)).payments) {
      const provider = services.payments.get(payment.provider)
      if (payment.status === "paid") await provider.refund(payment.reference, payment.amount)
      else if (payment.status === "pending" || payment.status === "on_terms" || payment.status === "on_delivery") await provider.cancel(payment.reference)
      else continue
      const refunded = payment.status === "paid"
      await db.transaction(async (tx) => {
        await this.#lock(tx, orderId)
        await tx
          .update(payments)
          .set({ status: refunded ? "refunded" : "failed" })
          .where(and(eq(payments.id, payment.id), eq(payments.status, payment.status)))
        await tx
          .update(orders)
          .set({ payment_status: refunded ? "refunded" : "unpaid", due_at: null })
          .where(and(eq(orders.id, orderId), refunded ? undefined : ne(orders.payment_status, "paid")))
      })
    }
    return this.get(orderId)
  }

  async ship(orderId: string, tracking: string | null) {
    await this.#kernel.db.transaction(async (tx) => {
      const order = await this.#lock(tx, orderId)
      if (order.status !== "confirmed") throw conflict("cannot_ship", `An order that is ${order.status} cannot ship`)
      await tx.update(orders).set({ status: "shipped", tracking }).where(eq(orders.id, orderId))
      await this.#kernel.services.inventory.settle(tx, orderId, "ship")
      await this.#kernel.emit(tx, "order.shipped", { order_id: orderId })
    })
    return this.get(orderId)
  }

  /** Records money that came outside a gateway: an invoice paid by bank, or cash from a courier. */
  async markPaid(orderId: string) {
    await this.#kernel.db.transaction(async (tx) => {
      const order = await this.#lock(tx, orderId)
      const open = order.payment_status
      if ((open !== "on_terms" && open !== "on_delivery") || order.status === "canceled" || order.status === "returned") {
        throw conflict("nothing_to_collect", "This order has no open invoice or cash to collect")
      }
      if (open === "on_delivery" && order.status !== "shipped") {
        throw conflict("not_shipped", "Mark the order as shipped before you record its cash")
      }
      await tx.update(orders).set({ payment_status: "paid" }).where(eq(orders.id, orderId))
      await tx
        .update(payments)
        .set({ status: "paid" })
        .where(and(eq(payments.order_id, orderId), eq(payments.status, open)))
    })
    return this.get(orderId)
  }

  /** The buyer refused a cash parcel and it came back. `restock` puts the units on sale again. */
  async markReturned(orderId: string, restock: boolean) {
    const { db, services } = this.#kernel
    await db.transaction(async (tx) => {
      const order = await this.#lock(tx, orderId)
      if (order.status !== "shipped" || order.payment_status !== "on_delivery") {
        throw conflict("cannot_return", "Only a shipped cash order that was not paid can come back this way")
      }
      await tx.update(orders).set({ status: "returned", payment_status: "unpaid" }).where(eq(orders.id, orderId))
      await tx
        .update(payments)
        .set({ status: "failed" })
        .where(and(eq(payments.order_id, orderId), eq(payments.status, "on_delivery")))
      if (restock) {
        const lines = await tx.select().from(orderLines).where(eq(orderLines.order_id, orderId))
        const { id } = await services.catalog.defaultLocation(tx)
        await services.inventory.add(tx, id, lines)
      }
      await this.#kernel.emit(tx, "order.returned", { order_id: orderId })
    })
    return this.get(orderId)
  }

  /** Cancels orders nobody paid for, so their stock can be sold. */
  async expireUnpaid(olderThanMinutes: number) {
    const stale = await this.#kernel.db
      .select({ id: orders.id, old: sql<boolean>`${orders.created_at} < now() - interval '1 day'` })
      .from(orders)
      .where(
        and(eq(orders.status, "pending"), lt(orders.created_at, sql`now() - make_interval(mins => ${olderThanMinutes})`))
      )
      .limit(100)
    for (const { id, old } of stale) {
      try {
        const { status, payments } = await this.checkPayments(id)
        if (status !== "pending") continue
        // Close the payment page first, so nobody pays for an order that just ended.
        await this.#closePayments(payments)
      } catch (error) {
        console.error(`Could not close the payment of order ${id}:`, error)
        // It is tried again later, but stock is not held for more than a day.
        if (!old) continue
      }
      await this.cancel(id).catch((error) => console.error(`Could not expire order ${id}:`, error))
    }
    return stale.length
  }

  async list() {
    return this.#kernel.db.select().from(orders).orderBy(desc(orders.created_at)).limit(200)
  }

  async get(id: string) {
    const db = this.#kernel.db
    const [found] = await db
      .select({ order: orders, channel: channels.name, channel_kind: channels.kind })
      .from(orders)
      .innerJoin(channels, eq(channels.id, orders.channel_id))
      .where(eq(orders.id, id))
    if (!found) throw notFound("Order")
    const [lines, paid] = await Promise.all([
      db.select().from(orderLines).where(eq(orderLines.order_id, id)).orderBy(asc(orderLines.title), asc(orderLines.sku)),
      db.select().from(payments).where(eq(payments.order_id, id)).orderBy(asc(payments.created_at)),
    ])
    return { ...found.order, channel: found.channel, channel_kind: found.channel_kind, lines, payments: paid }
  }

  /** What each vendor sold and is owed, for orders confirmed or shipped. */
  async vendorSales(vendorId: string) {
    const share = sql`round(${orderLines.total} * ${orderLines.commission_bps} / 10000.0)`
    return this.#kernel.db
      .select({
        currency: orders.currency,
        orders: sql<number>`count(distinct ${orders.id})::int`,
        sales: sql<number>`sum(${orderLines.total})::float8`,
        commission: sql<number>`sum(${share})::float8`,
        owed: sql<number>`sum(${orderLines.total} - ${share})::float8`,
      })
      .from(orderLines)
      .innerJoin(orders, eq(orders.id, orderLines.order_id))
      .where(and(eq(orderLines.vendor_id, vendorId), inArray(orders.status, ["confirmed", "shipped"])))
      .groupBy(orders.currency)
  }
}
