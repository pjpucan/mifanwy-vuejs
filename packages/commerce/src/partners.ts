import { type Kernel, newId, notFound } from "@mifanwy/framework"
import { asc, eq } from "drizzle-orm"
import { z } from "zod"
import { companies, priceGroups, products, vendors } from "./schema.ts"

export const CreateCompany = z.object({
  name: z.string().trim().min(1).max(200),
  tax_id: z.string().trim().max(60).optional(),
  price_group_id: z.string().optional(),
  payment_terms_days: z.number().int().min(1).max(180).optional(),
})
export const CreateVendor = z.object({
  name: z.string().trim().min(1).max(200),
  handle: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  commission_bps: z.number().int().min(0).max(10_000).default(0),
})

/** Businesses on both sides of a sale: B2B companies that buy, and vendors that sell. */
export class Partners {
  #kernel: Kernel
  constructor(kernel: Kernel) {
    this.#kernel = kernel
  }

  async createPriceGroup(name: string) {
    const [group] = await this.#kernel.db
      .insert(priceGroups)
      .values({ id: newId("group"), name })
      .onConflictDoUpdate({ target: priceGroups.name, set: { name } })
      .returning()
    return group!
  }
  listPriceGroups() {
    return this.#kernel.db.select().from(priceGroups).orderBy(asc(priceGroups.name))
  }

  async createCompany(input: z.output<typeof CreateCompany>) {
    if (input.price_group_id) {
      const [group] = await this.#kernel.db.select().from(priceGroups).where(eq(priceGroups.id, input.price_group_id))
      if (!group) throw notFound("Price group")
    }
    const [company] = await this.#kernel.db.insert(companies).values({ id: newId("comp"), ...input }).returning()
    return company!
  }
  listCompanies() {
    return this.#kernel.db.select().from(companies).orderBy(asc(companies.name)).limit(500)
  }

  async createVendor(input: z.output<typeof CreateVendor>) {
    const [vendor] = await this.#kernel.db.insert(vendors).values({ id: newId("vendor"), ...input }).returning()
    return vendor!
  }
  listVendors() {
    return this.#kernel.db.select().from(vendors).orderBy(asc(vendors.name)).limit(500)
  }

  async setProductVendor(productId: string, vendorId: string | null) {
    if (vendorId) {
      const [vendor] = await this.#kernel.db.select().from(vendors).where(eq(vendors.id, vendorId))
      if (!vendor) throw notFound("Vendor")
    }
    const [product] = await this.#kernel.db
      .update(products).set({ vendor_id: vendorId }).where(eq(products.id, productId)).returning()
    if (!product) throw notFound("Product")
    return product
  }
}
