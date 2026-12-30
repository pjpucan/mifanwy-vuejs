import { conflict, type Db, newId, notFound } from "@mifanwy/framework"
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { orderLines, reservations, stock, variants } from "./schema.ts"

export class Inventory {
  /** Sets the counted stock at a location. It cannot drop below what orders already hold. */
  async setStock(db: Db, variantId: string, locationId: string, stocked: number) {
    const [variant] = await db.select({ id: variants.id }).from(variants).where(eq(variants.id, variantId))
    if (!variant) throw notFound("Variant")
    const [row] = await db
      .insert(stock)
      .values({ variant_id: variantId, location_id: locationId, stocked })
      .onConflictDoUpdate({
        target: [stock.variant_id, stock.location_id],
        set: { stocked },
        setWhere: sql`${stock.reserved} <= ${stocked}`,
      })
      .returning()
    if (!row) throw conflict("stock_reserved", "Orders already hold more units than that")
    return row
  }

  /**
   * Holds stock for order lines, inside the caller's transaction. Rows are taken in a fixed
   * order so two checkouts with the same items cannot block each other.
   */
  async reserve(
    tx: Db,
    lines: { order_line_id: string; variant_id: string; sku: string; quantity: number }[],
    /** Take from this location only, as a shop counter does. */
    onlyLocation: string | null = null
  ) {
    const sorted = [...lines].sort((a, b) => (a.variant_id < b.variant_id ? -1 : 1))
    for (const line of sorted) {
      const levels = await tx
        .select()
        .from(stock)
        .where(and(eq(stock.variant_id, line.variant_id), onlyLocation ? eq(stock.location_id, onlyLocation) : undefined))
        .orderBy(asc(stock.location_id))
        .for("update")
      // One location for the whole line if possible, otherwise the fullest ones first.
      const free = levels.map((l) => ({ ...l, free: l.stocked - l.reserved })).sort((a, b) => b.free - a.free)
      let needed = line.quantity
      for (const level of free) {
        const take = Math.min(needed, level.free)
        if (take <= 0) break
        await tx
          .update(stock)
          .set({ reserved: sql`${stock.reserved} + ${take}` })
          .where(and(eq(stock.variant_id, line.variant_id), eq(stock.location_id, level.location_id)))
        await tx.insert(reservations).values({
          id: newId("res"), order_line_id: line.order_line_id, variant_id: line.variant_id,
          location_id: level.location_id, quantity: take,
        })
        needed -= take
      }
      if (needed > 0) {
        throw conflict("out_of_stock", `Only ${line.quantity - needed} of ${line.sku} left. Lower the quantity to continue.`)
      }
    }
  }

  /** Puts units that came back on sale at one location. */
  async add(tx: Db, locationId: string, lines: { variant_id: string | null; quantity: number }[]) {
    // A deleted variant has no stock to return to. The fixed order avoids deadlocks.
    const known = lines.flatMap((l) => (l.variant_id ? [{ variant_id: l.variant_id, quantity: l.quantity }] : []))
    known.sort((a, b) => (a.variant_id < b.variant_id ? -1 : 1))
    for (const { variant_id, quantity } of known) {
      await tx
        .insert(stock)
        .values({ variant_id, location_id: locationId, stocked: quantity })
        .onConflictDoUpdate({ target: [stock.variant_id, stock.location_id], set: { stocked: sql`${stock.stocked} + ${quantity}` } })
    }
  }

  /** Ends an order's holds: `ship` takes the units out of stock, `release` gives them back. */
  async settle(tx: Db, orderId: string, how: "ship" | "release") {
    const held = await tx
      .delete(reservations)
      .where(
        inArray(
          reservations.order_line_id,
          tx.select({ id: orderLines.id }).from(orderLines).where(eq(orderLines.order_id, orderId))
        )
      )
      .returning()
    const key = (r: { variant_id: string; location_id: string }) => `${r.variant_id} ${r.location_id}`
    held.sort((a, b) => (key(a) < key(b) ? -1 : 1))
    for (const r of held) {
      await tx
        .update(stock)
        .set({
          reserved: sql`${stock.reserved} - ${r.quantity}`,
          ...(how === "ship" && { stocked: sql`${stock.stocked} - ${r.quantity}` }),
        })
        .where(and(eq(stock.variant_id, r.variant_id), eq(stock.location_id, r.location_id)))
    }
  }
}
