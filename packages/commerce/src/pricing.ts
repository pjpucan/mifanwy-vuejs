import { CommerceError, type Db, notFound } from "@mifanwy/framework"
import { and, eq, inArray, isNull, or } from "drizzle-orm"
import { prices, products, variants } from "./schema.ts"

export type LineInput = {
  variant_id: string
  quantity: number
  customization?: { type: string; ref?: string; spec?: unknown } | null
}

export type CustomizationPrice = { unit_price: number; summary: string }

/**
 * How an add-on takes part in carts without the cart knowing about it. The print add-on
 * uses this for designs. Engraving or gift wrap could work the same way.
 */
export interface Customizer {
  /** Throws if the saved customization cannot be used with this product. */
  check(db: Db, ref: string, productId: string): Promise<void>
  /** Prices lines together, so quantity discounts can span sizes. One result per line, in order. */
  price(
    db: Db,
    lines: { product_id: string; quantity: number; ref?: string; spec?: unknown }[],
    currency: string
  ): Promise<CustomizationPrice[]>
}

export class Pricing {
  readonly #customizers = new Map<string, Customizer>()

  registerCustomizer(type: string, customizer: Customizer) {
    this.#customizers.set(type, customizer)
  }

  customizer(type: string) {
    const found = this.#customizers.get(type)
    if (!found) throw new CommerceError("unknown_customization", `This store has no "${type}" customization`)
    return found
  }

  /** The one place prices are worked out. The product page, cart and order all use it. */
  async priceLines(
    db: Db,
    lines: LineInput[],
    { currency, priceGroupId = null, publishedOnly = true }: { currency: string; priceGroupId?: string | null; publishedOnly?: boolean }
  ) {
    if (!lines.length) return { lines: [], subtotal: 0 }
    const ids = [...new Set(lines.map((l) => l.variant_id))]
    // One after the other, because a transaction runs one query at a time.
    const found = await db
        .select({ variant: variants, product: products })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.product_id))
        .where(inArray(variants.id, ids))
    const rules = await db
        .select()
        .from(prices)
        .where(
          and(
            inArray(prices.variant_id, ids),
            eq(prices.currency, currency),
            priceGroupId
              ? or(isNull(prices.price_group_id), eq(prices.price_group_id, priceGroupId))
              : isNull(prices.price_group_id)
          )
        )
    const byId = new Map(found.map((f) => [f.variant.id, f]))
    const perProduct = new Map<string, number>()
    for (const line of lines) {
      const item = byId.get(line.variant_id)
      if (!item) throw notFound("Variant")
      if (publishedOnly && item.product.status !== "published") {
        throw new CommerceError("not_for_sale", `${item.product.title} is not for sale right now`)
      }
      perProduct.set(item.product.id, (perProduct.get(item.product.id) ?? 0) + line.quantity)
    }

    const priced = lines.map((line) => {
      const { variant, product } = byId.get(line.variant_id)!
      const quantityOfProduct = perProduct.get(product.id)!
      const amounts = rules
        .filter((r) => r.variant_id === variant.id && r.min_quantity <= quantityOfProduct)
        .map((r) => r.amount)
      if (!amounts.length) {
        throw new CommerceError("no_price", `${product.title} has no price in ${currency.toUpperCase()}`)
      }
      return {
        ...line, variant, product,
        unit_price: Math.min(...amounts),
        customization_unit_price: 0,
        customization_summary: null as string | null,
        total: 0,
      }
    })

    for (const type of new Set(priced.flatMap((l) => (l.customization ? [l.customization.type] : [])))) {
      const group = priced.filter((l) => l.customization?.type === type)
      const results = await this.customizer(type).price(
        db,
        group.map((l) => ({
          product_id: l.product.id, quantity: l.quantity, ref: l.customization!.ref, spec: l.customization!.spec,
        })),
        currency
      )
      group.forEach((line, i) => {
        line.customization_unit_price = results[i]!.unit_price
        line.customization_summary = results[i]!.summary
      })
    }

    let subtotal = 0
    for (const line of priced) {
      line.total = (line.unit_price + line.customization_unit_price) * line.quantity
      subtotal += line.total
    }
    return { lines: priced, subtotal }
  }
}
