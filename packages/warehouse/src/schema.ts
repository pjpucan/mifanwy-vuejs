import { sql } from "drizzle-orm"
import { boolean, check, index, integer, pgTable, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core"

/** A shelf, rack or box inside one stock location. */
export const bins = pgTable(
  "warehouse_bin",
  { id: text().primaryKey(), code: text().notNull(), location_id: text().notNull() },
  (t) => [unique("warehouse_bin_code").on(t.location_id, t.code)]
)

export const binStock = pgTable(
  "warehouse_bin_stock",
  {
    id: text().primaryKey(),
    bin_id: text().notNull().references(() => bins.id),
    variant_id: text().notNull(),
    quantity: integer().notNull(),
    /** Units promised to open pick lists. */
    allocated: integer().notNull().default(0),
  },
  (t) => [
    unique("warehouse_bin_variant").on(t.bin_id, t.variant_id),
    index("warehouse_bin_stock_variant").on(t.variant_id),
    check("warehouse_bin_not_overpicked", sql`allocated >= 0 AND allocated <= quantity`),
  ]
)

export const pickLists = pgTable(
  "warehouse_pick_list",
  {
    id: text().primaryKey(),
    order_id: text().notNull(),
    order_number: integer().notNull(),
    status: text({ enum: ["open", "picked", "canceled"] }).notNull().default("open"),
    created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("warehouse_one_list_per_order").on(t.order_id).where(sql`status <> 'canceled'`)]
)

export const pickLines = pgTable(
  "warehouse_pick_line",
  {
    id: text().primaryKey(),
    pick_list_id: text().notNull().references(() => pickLists.id, { onDelete: "cascade" }),
    bin_stock_id: text().notNull().references(() => binStock.id),
    bin_code: text().notNull(),
    title: text().notNull(),
    sku: text().notNull(),
    quantity: integer().notNull(),
    picked: boolean().notNull().default(false),
  },
  (t) => [index("warehouse_pick_line_list").on(t.pick_list_id)]
)
