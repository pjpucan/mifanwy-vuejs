import { CommerceError, type Db, type Kernel, newId, notFound } from "@mifanwy/framework"
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import { locations, prices, type ProductOption, products, stock, variants, vendors } from "./schema.ts"

const Handle = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes")

export const CreateProduct = z.object({
  handle: Handle,
  title: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(100).optional(),
  description: z.string().max(10_000).default(""),
  status: z.enum(["draft", "published"]).default("draft"),
  vendor_id: z.string().optional(),
  options: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(40),
        values: z
          .array(z.object({
            value: z.string().trim().min(1).max(60),
            swatch: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
          }))
          .min(1)
          .max(100),
      })
    )
    .max(3),
  sku_prefix: z.string().trim().min(1).max(40),
  currency: z.string().length(3).toLowerCase(),
  price: z.number().int().min(0),
  stock: z.number().int().min(0).default(0),
})

export const UpdateProduct = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  brand: z.string().trim().max(100).nullable().optional(),
  description: z.string().max(10_000).optional(),
  status: z.enum(["draft", "published"]).optional(),
  images: z.array(z.string().max(500).regex(/^(\/images\/|https:\/\/)/)).max(20).optional(),
})

export const SetPrice = z.object({
  currency: z.string().length(3).toLowerCase(),
  amount: z.number().int().min(0),
  min_quantity: z.number().int().min(1).default(1),
  price_group_id: z.string().nullable().default(null),
})

/** Every combination of the option values: S/Black, S/White, M/Black and so on. */
function combinations(options: ProductOption[]): Record<string, string>[] {
  return options.reduce<Record<string, string>[]>(
    (rows, option) => rows.flatMap((row) => option.values.map((v) => ({ ...row, [option.name]: v.value }))),
    [{}]
  )
}

const skuPart = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]+/g, "")

export class Catalog {
  #kernel: Kernel
  constructor(kernel: Kernel) {
    this.#kernel = kernel
  }

  async createProduct(input: z.output<typeof CreateProduct>) {
    const names = input.options.map((o) => o.name)
    if (new Set(names).size !== names.length) throw new CommerceError("duplicate_option", "Option names must differ")
    const rows = combinations(input.options)
    if (rows.length > 1000) throw new CommerceError("too_many_variants", "A product can have up to 1,000 variants")
    const skus = rows.map((options) => [input.sku_prefix, ...Object.values(options).map(skuPart)].join("-"))
    if (new Set(skus).size !== skus.length) {
      throw new CommerceError("duplicate_sku", "Two option values are too alike to make different SKUs")
    }

    return this.#kernel.db.transaction(async (tx) => {
      const taken = await tx.select({ sku: variants.sku }).from(variants).where(inArray(variants.sku, skus)).limit(1)
      if (taken[0]) throw new CommerceError("duplicate_sku", `SKU ${taken[0].sku} is already used`, 409)
      const [product] = await tx
        .insert(products)
        .values({ id: newId("prod"), ...input })
        .onConflictDoNothing({ target: products.handle })
        .returning()
      if (!product) throw new CommerceError("duplicate_handle", `The handle ${input.handle} is already used`, 409)

      const created = rows.map((options, position) => ({
        id: newId("var"), product_id: product.id, sku: skus[position]!, options, position,
      }))
      await tx.insert(variants).values(created)
      await tx.insert(prices).values(
        created.map((v) => ({ id: newId("price"), variant_id: v.id, currency: input.currency, amount: input.price }))
      )
      const location = await this.defaultLocation(tx)
      await tx.insert(stock).values(
        created.map((v) => ({ variant_id: v.id, location_id: location.id, stocked: input.stock }))
      )
      return product
    })
  }

  async defaultLocation(db: Db) {
    await db.insert(locations).values({ id: newId("loc"), name: "Main stockroom" }).onConflictDoNothing()
    const [location] = await db.select().from(locations).orderBy(asc(locations.name)).limit(1)
    return location!
  }

  async updateProduct(id: string, input: z.output<typeof UpdateProduct>) {
    if (!Object.keys(input).length) throw new CommerceError("nothing_to_change", "Send at least one field")
    const [product] = await this.#kernel.db.update(products).set(input).where(eq(products.id, id)).returning()
    if (!product) throw notFound("Product")
    return product
  }

  /** Sets one price rule for every variant of a product. */
  async setProductPrice(productId: string, rule: z.output<typeof SetPrice>) {
    await this.#kernel.db.transaction(async (tx) => {
      const rows = await tx.select({ id: variants.id }).from(variants).where(eq(variants.product_id, productId))
      if (!rows.length) throw notFound("Product")
      for (const { id } of rows) await this.#writePrice(tx, id, rule)
    })
  }

  async setVariantPrice(variantId: string, rule: z.output<typeof SetPrice>) {
    const [row] = await this.#kernel.db.select().from(variants).where(eq(variants.id, variantId))
    if (!row) throw notFound("Variant")
    await this.#writePrice(this.#kernel.db, variantId, rule)
  }

  async #writePrice(db: Db, variant_id: string, rule: z.output<typeof SetPrice>) {
    await db
      .insert(prices)
      .values({ id: newId("price"), variant_id, ...rule })
      .onConflictDoUpdate({
        target: [prices.variant_id, prices.currency, prices.min_quantity, prices.price_group_id],
        set: { amount: rule.amount },
      })
  }

  async list(filter: { published: boolean; currency: string }) {
    const rows = await this.#kernel.db
      .select()
      .from(products)
      .where(filter.published ? eq(products.status, "published") : undefined)
      .orderBy(desc(products.created_at))
      .limit(200)
    if (!rows.length) return []
    const lowest = await this.#kernel.db
      .select({ product_id: variants.product_id, amount: sql<number>`min(${prices.amount})::int` })
      .from(prices)
      .innerJoin(variants, eq(variants.id, prices.variant_id))
      .where(
        and(
          inArray(variants.product_id, rows.map((r) => r.id)),
          eq(prices.currency, filter.currency),
          eq(prices.min_quantity, 1),
          sql`${prices.price_group_id} is null`
        )
      )
      .groupBy(variants.product_id)
    const from = new Map(lowest.map((l) => [l.product_id, l.amount]))
    return rows.map((r) => ({ ...r, price_from: from.get(r.id) ?? null, currency: filter.currency }))
  }

  /** One product with its variants, public prices and sellable stock. */
  async get(where: { id: string } | { handle: string }, currency: string) {
    const db = this.#kernel.db
    const [found] = await db
      .select({ product: products, vendor: { id: vendors.id, name: vendors.name } })
      .from(products)
      .leftJoin(vendors, eq(vendors.id, products.vendor_id))
      .where("id" in where ? eq(products.id, where.id) : eq(products.handle, where.handle))
    if (!found) throw notFound("Product")
    const rows = await db
      .select()
      .from(variants)
      .where(eq(variants.product_id, found.product.id))
      .orderBy(asc(variants.position))
    const ids = rows.map((r) => r.id)
    const [priceRows, stockRows] = ids.length
      ? await Promise.all([
          db
            .select()
            .from(prices)
            .where(and(inArray(prices.variant_id, ids), eq(prices.currency, currency), sql`${prices.price_group_id} is null`))
            .orderBy(asc(prices.min_quantity)),
          db
            .select({
              variant_id: stock.variant_id,
              stocked: sql<number>`sum(stocked)::int`,
              reserved: sql<number>`sum(reserved)::int`,
            })
            .from(stock)
            .where(inArray(stock.variant_id, ids))
            .groupBy(stock.variant_id),
        ])
      : [[], []]
    const levels = new Map(stockRows.map((s) => [s.variant_id, s]))
    return {
      ...found.product,
      vendor: found.vendor,
      currency,
      variants: rows.map((v) => {
        const level = levels.get(v.id)
        return {
          ...v,
          stocked: level?.stocked ?? 0,
          reserved: level?.reserved ?? 0,
          available: (level?.stocked ?? 0) - (level?.reserved ?? 0),
          prices: priceRows
            .filter((p) => p.variant_id === v.id)
            .map((p) => ({ amount: p.amount, min_quantity: p.min_quantity })),
        }
      }),
    }
  }
}
