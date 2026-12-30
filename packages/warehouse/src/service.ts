import { schema } from "@mifanwy/commerce"
import { CommerceError, conflict, type Db, type Kernel, newId, notFound } from "@mifanwy/framework"
import { and, asc, desc, eq, inArray, notExists, sql } from "drizzle-orm"
import { bins, binStock, pickLines, pickLists } from "./schema.ts"

const { orders, orderLines, reservations, stock, variants } = schema

export class Warehouse {
  #kernel: Kernel
  constructor(kernel: Kernel) {
    this.#kernel = kernel
  }

  async addBin(code: string) {
    const location = await this.#kernel.services.catalog.defaultLocation(this.#kernel.db)
    const [bin] = await this.#kernel.db
      .insert(bins).values({ id: newId("bin"), code, location_id: location.id }).onConflictDoNothing().returning()
    if (!bin) throw conflict("duplicate_bin", `Bin ${code} already exists`)
    return bin
  }

  async listBins() {
    const db = this.#kernel.db
    const [all, contents] = await Promise.all([
      db.select().from(bins).orderBy(asc(bins.code)),
      db
        .select({ bin_id: binStock.bin_id, sku: variants.sku, quantity: binStock.quantity, allocated: binStock.allocated })
        .from(binStock)
        .innerJoin(variants, eq(variants.id, binStock.variant_id))
        .orderBy(asc(variants.sku)),
    ])
    return all.map((bin) => ({ ...bin, stock: contents.filter((c) => c.bin_id === bin.id) }))
  }

  /** Puts delivered units in a bin and makes them sellable, in one transaction. */
  async receive(binId: string, sku: string, quantity: number) {
    return this.#kernel.db.transaction(async (tx) => {
      const [bin] = await tx.select().from(bins).where(eq(bins.id, binId))
      if (!bin) throw notFound("Bin")
      const [variant] = await tx.select().from(variants).where(eq(variants.sku, sku))
      if (!variant) throw new CommerceError("not_found", `No item has the SKU ${sku}`, 404)
      await tx
        .insert(binStock)
        .values({ id: newId("bstk"), bin_id: bin.id, variant_id: variant.id, quantity })
        .onConflictDoUpdate({
          target: [binStock.bin_id, binStock.variant_id],
          set: { quantity: sql`${binStock.quantity} + ${quantity}` },
        })
      await tx
        .insert(stock)
        .values({ variant_id: variant.id, location_id: bin.location_id, stocked: quantity })
        .onConflictDoUpdate({
          target: [stock.variant_id, stock.location_id],
          set: { stocked: sql`${stock.stocked} + ${quantity}` },
        })
    })
  }

  /** Orders that can ship but have no pick list, usually because the bins were short. */
  async waiting() {
    const db = this.#kernel.db
    return db
      .select({ id: orders.id, number: orders.number, units: sql<number>`sum(${orderLines.quantity})::int` })
      .from(orders)
      .innerJoin(orderLines, eq(orderLines.order_id, orders.id))
      .where(
        and(
          eq(orders.status, "confirmed"),
          notExists(
            db.select().from(pickLists).where(and(eq(pickLists.order_id, orders.id), sql`${pickLists.status} <> 'canceled'`))
          )
        )
      )
      .groupBy(orders.id)
      .orderBy(asc(orders.number))
      .limit(200)
  }

  /** Follows the stock the order already holds and finds the bins to take it from. */
  async createPickList(orderId: string) {
    return this.#kernel.db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("share")
      if (!order) throw notFound("Order")
      if (order.status !== "confirmed") throw conflict("not_ready", "Only a confirmed order can be picked")
      const [list] = await tx
        .insert(pickLists)
        .values({ id: newId("pick"), order_id: order.id, order_number: order.number })
        .onConflictDoNothing()
        .returning()
      if (!list) throw conflict("already_listed", "This order already has a pick list")

      const held = await tx
        .select({
          variant_id: reservations.variant_id, location_id: reservations.location_id, quantity: reservations.quantity,
          title: orderLines.title, sku: orderLines.sku, options: orderLines.options,
        })
        .from(reservations)
        .innerJoin(orderLines, eq(orderLines.id, reservations.order_line_id))
        .where(eq(orderLines.order_id, orderId))
      // Fixed order of locking, so two lists with the same items cannot block each other.
      held.sort((a, b) => (a.variant_id < b.variant_id ? -1 : 1))
      for (const item of held) await this.#allocate(tx, list.id, item)
      return list
    })
  }

  async #allocate(
    tx: Db,
    listId: string,
    item: { variant_id: string; location_id: string; quantity: number; title: string; sku: string; options: Record<string, string> }
  ) {
    const rows = await tx
      .select({ id: binStock.id, code: bins.code, free: sql<number>`${binStock.quantity} - ${binStock.allocated}` })
      .from(binStock)
      .innerJoin(bins, eq(bins.id, binStock.bin_id))
      .where(and(eq(binStock.variant_id, item.variant_id), eq(bins.location_id, item.location_id)))
      .orderBy(asc(binStock.id))
      .for("update", { of: binStock })
    // Fullest bin first keeps the number of stops down.
    rows.sort((a, b) => b.free - a.free || a.code.localeCompare(b.code))
    let needed = item.quantity
    for (const row of rows) {
      const take = Math.min(needed, row.free)
      if (take <= 0) break
      await tx.update(binStock).set({ allocated: sql`${binStock.allocated} + ${take}` }).where(eq(binStock.id, row.id))
      await tx.insert(pickLines).values({
        id: newId("pline"), pick_list_id: listId, bin_stock_id: row.id, bin_code: row.code, quantity: take,
        title: [item.title, ...Object.values(item.options)].join(" · "), sku: item.sku,
      })
      needed -= take
    }
    if (needed > 0) throw conflict("bins_short", `Bins are short by ${needed} of ${item.sku}. Receive stock first.`)
  }

  async listPickLists() {
    const db = this.#kernel.db
    const lists = await db.select().from(pickLists).orderBy(desc(pickLists.created_at)).limit(100)
    const lines = lists.length
      ? await db
          .select()
          .from(pickLines)
          .where(inArray(pickLines.pick_list_id, lists.map((l) => l.id)))
          .orderBy(asc(pickLines.bin_code), asc(pickLines.sku))
      : []
    return lists.map((list) => ({ ...list, lines: lines.filter((l) => l.pick_list_id === list.id) }))
  }

  /** Takes a line's units out of the bin. Sending it twice removes them once. */
  async pick(lineId: string) {
    await this.#kernel.db.transaction(async (tx) => {
      const [line] = await tx.select().from(pickLines).where(eq(pickLines.id, lineId))
      if (!line) throw notFound("Pick line")
      await this.#pickOpenLines(tx, line.pick_list_id, lineId)
    })
  }

  async #pickOpenLines(tx: Db, listId: string, onlyLine?: string) {
    const [list] = await tx.select().from(pickLists).where(eq(pickLists.id, listId)).for("update")
    const lines = await tx.select().from(pickLines).where(eq(pickLines.pick_list_id, listId)).orderBy(asc(pickLines.bin_stock_id))
    if (list?.status !== "open") {
      if (onlyLine && !lines.find((l) => l.id === onlyLine)?.picked) throw conflict("list_closed", "This pick list is closed")
      return
    }
    for (const line of lines) {
      if (line.picked || (onlyLine && line.id !== onlyLine)) continue
      await tx
        .update(binStock)
        .set({ quantity: sql`${binStock.quantity} - ${line.quantity}`, allocated: sql`${binStock.allocated} - ${line.quantity}` })
        .where(eq(binStock.id, line.bin_stock_id))
      await tx.update(pickLines).set({ picked: true }).where(eq(pickLines.id, line.id))
      line.picked = true
    }
    if (lines.every((l) => l.picked)) await tx.update(pickLists).set({ status: "picked" }).where(eq(pickLists.id, listId))
  }

  async #liveList(tx: Db, orderId: string) {
    const [list] = await tx
      .select()
      .from(pickLists)
      .where(and(eq(pickLists.order_id, orderId), sql`${pickLists.status} <> 'canceled'`))
      .for("update")
    return list
  }

  /** Gives promised units back, and returns picked ones to their bins. */
  async cancelForOrder(orderId: string) {
    await this.#kernel.db.transaction(async (tx) => {
      const list = await this.#liveList(tx, orderId)
      if (!list) return
      const lines = await tx.select().from(pickLines).where(eq(pickLines.pick_list_id, list.id)).orderBy(asc(pickLines.bin_stock_id))
      for (const line of lines) {
        await tx
          .update(binStock)
          .set(
            line.picked
              ? { quantity: sql`${binStock.quantity} + ${line.quantity}` }
              : { allocated: sql`${binStock.allocated} - ${line.quantity}` }
          )
          .where(eq(binStock.id, line.bin_stock_id))
      }
      await tx.update(pickLists).set({ status: "canceled" }).where(eq(pickLists.id, list.id))
    })
  }

  /** A shipped order has left the shelf, even if nobody pressed Pick. */
  async finishForOrder(orderId: string) {
    await this.#kernel.db.transaction(async (tx) => {
      const list = await this.#liveList(tx, orderId)
      if (list) await this.#pickOpenLines(tx, list.id)
    })
  }
}
