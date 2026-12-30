import { CommerceError, conflict, type Db, type Kernel, newId, notFound } from "@mifanwy/framework"
import { and, desc, eq, ne, sql } from "drizzle-orm"
import { z } from "zod"
import { carts, discounts, orders } from "./schema.ts"

const Code = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{2,29}$/, "Use 3 to 30 letters, numbers and dashes")
const limits = {
  /** The cart needs at least this much, before the discount. */
  min_subtotal: z.number().int().min(1).nullable(),
  starts_at: z.coerce.date().nullable(),
  ends_at: z.coerce.date().nullable(),
  usage_limit: z.number().int().min(1).max(1_000_000).nullable(),
  once_per_buyer: z.boolean(),
}
export const CreateDiscount = z
  .object({
    code: Code,
    kind: z.enum(["percent", "amount", "free_shipping"]),
    /** 1000 is 10% for `percent`. For `amount` it is in the smallest unit of the currency. */
    value: z.number().int().min(0).max(2_000_000_000).default(0),
    min_subtotal: limits.min_subtotal.default(null), starts_at: limits.starts_at.default(null), ends_at: limits.ends_at.default(null),
    usage_limit: limits.usage_limit.default(null), once_per_buyer: limits.once_per_buyer.default(false),
  })
  .refine((d) => d.kind === "free_shipping" || d.value > 0, { path: ["value"], error: "Must be more than 0" })
  .refine((d) => d.kind !== "percent" || d.value <= 10_000, { path: ["value"], error: "Cannot be more than 100%" })
  .refine((d) => !d.starts_at || !d.ends_at || d.starts_at < d.ends_at, { path: ["ends_at"], error: "Must be after the start" })
/** What a code gives never changes, so old orders stay clear. Make a new code instead. */
export const UpdateDiscount = z.object({ ...limits, active: z.boolean() }).partial()

type Discount = typeof discounts.$inferSelect
export type CartDiscount = { code: string; amount: number; free_shipping: boolean }

/** Codes that shoppers type in. The store pays for them: vendors are still owed their share of the full price. */
export class Discounts {
  #kernel: Kernel
  constructor(kernel: Kernel) {
    this.#kernel = kernel
  }

  async create(currency: string, input: z.output<typeof CreateDiscount>) {
    const [discount] = await this.#kernel.db.insert(discounts)
      .values({ id: newId("disc"), currency, ...input, value: input.kind === "free_shipping" ? 0 : input.value })
      .onConflictDoNothing().returning()
    if (!discount) throw conflict("code_taken", `There already is a code ${input.code}`)
    return discount
  }

  async update(id: string, input: z.output<typeof UpdateDiscount>) {
    const [discount] = Object.keys(input).length
      ? await this.#kernel.db.update(discounts).set(input).where(eq(discounts.id, id)).returning()
      : await this.#kernel.db.select().from(discounts).where(eq(discounts.id, id))
    if (!discount) throw notFound("Discount")
    return discount
  }

  /** Every code with how often it was used and what it cost. Canceled orders do not count. */
  async list() {
    const rows = await this.#kernel.db
      .select({
        discount: discounts,
        uses: sql<number>`count(${orders.id})::int`,
        given: sql<number>`coalesce(sum(${orders.discount}), 0)::float8`,
        sales: sql<number>`coalesce(sum(${orders.total}), 0)::float8`,
      })
      .from(discounts)
      .leftJoin(orders, and(eq(orders.discount_id, discounts.id), ne(orders.status, "canceled")))
      .groupBy(discounts.id)
      .orderBy(desc(discounts.created_at))
    return rows.map(({ discount, ...use }) => ({ ...discount, ...use }))
  }

  async #uses(db: Db, id: string, email?: string) {
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(orders)
      .where(and(eq(orders.discount_id, id), ne(orders.status, "canceled"), email === undefined ? undefined : sql`lower(${orders.email}) = ${email.toLowerCase()}`))
    return row!.n
  }

  /** What a code does for a cart, or why it does nothing. */
  async #work(db: Db, d: Discount, cart: { currency: string; subtotal: number; company: unknown }): Promise<CartDiscount | string> {
    const now = new Date()
    if (!d.active || d.currency !== cart.currency || (d.starts_at && d.starts_at > now)) return `The code ${d.code} is not valid`
    if (d.ends_at && d.ends_at <= now) return `The code ${d.code} has ended`
    if (cart.company) return "Discount codes do not work together with company prices"
    if (d.min_subtotal && cart.subtotal < d.min_subtotal) {
      const format = new Intl.NumberFormat("en", { style: "currency", currency: d.currency })
      return `The code ${d.code} needs an order of at least ${format.format(d.min_subtotal / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2))}`
    }
    if (d.usage_limit && (await this.#uses(db, d.id)) >= d.usage_limit) return `The code ${d.code} is used up`
    const off = d.kind === "percent" ? Math.round((cart.subtotal * d.value) / 10_000) : d.kind === "amount" ? d.value : 0
    return { code: d.code, amount: Math.min(off, cart.subtotal), free_shipping: d.kind === "free_shipping" }
  }

  /** Checked again each time a cart is read, so an ended code stops working at once. */
  async forCart(db: Db, cart: { discount_id: string | null; currency: string; subtotal: number; company: unknown }) {
    const none = { discount: null as CartDiscount | null, discount_problem: null as string | null }
    if (!cart.discount_id || !cart.subtotal) return none
    const [found] = await db.select().from(discounts).where(eq(discounts.id, cart.discount_id))
    if (!found) return none
    const result = await this.#work(db, found, cart)
    return typeof result === "string" ? { ...none, discount_problem: result } : { ...none, discount: result }
  }

  /** Finds a code that works for this cart, or explains why it does not. */
  async find(code: string, cart: { currency: string; subtotal: number; company: unknown }) {
    if (!cart.subtotal) throw new CommerceError("empty_cart", "Your cart is empty")
    const [found] = await this.#kernel.db.select().from(discounts).where(eq(discounts.code, code.trim().toUpperCase()))
    if (!found) throw new CommerceError("bad_code", "That code is not valid")
    const result = await this.#work(this.#kernel.db, found, cart)
    if (typeof result === "string") throw new CommerceError("bad_code", result)
    return found
  }

  /** Called while ordering. The lock stops two orders from sharing the last use. */
  async lockForOrder(tx: Db, cartId: string, email: string) {
    const [row] = await tx.select({ id: discounts.id, once: discounts.once_per_buyer, code: discounts.code }).from(discounts)
      .innerJoin(carts, eq(carts.discount_id, discounts.id)).where(eq(carts.id, cartId)).for("update", { of: discounts })
    if (row?.once && (await this.#uses(tx, row.id, email))) {
      throw conflict("code_used", `The code ${row.code} works once per buyer, and this email already used it. Remove the code to continue.`)
    }
  }
}
