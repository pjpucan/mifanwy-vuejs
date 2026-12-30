import { type AnyPgColumn, date, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"
import type { InvoiceDocument } from "./document.ts"
import type { InvoiceSettings } from "./settings.ts"

/** One row. Its lock makes sure that numbers follow each other with no gaps and no doubles. */
export const settings = pgTable("invoice_settings", {
  id: text().primaryKey(),
  data: jsonb().$type<InvoiceSettings>().notNull(),
  next_invoice: integer().notNull().default(1),
  next_credit_note: integer().notNull().default(1),
  enabled_at: timestamp({ withTimezone: true }),
})

/** Never changed or deleted once issued. A mistake is put right with a credit note and a new invoice. */
export const invoices = pgTable(
  "invoice",
  {
    id: text().primaryKey(),
    kind: text({ enum: ["invoice", "credit_note"] }).notNull(),
    prefix: text().notNull(),
    sequence: integer().notNull(),
    order_id: text().notNull(),
    /** For a credit note: the invoice that it takes back. */
    credits_id: text().references((): AnyPgColumn => invoices.id),
    /** Set when a credit note takes this invoice back. The document itself stays as it was. */
    credited_at: timestamp({ withTimezone: true }),
    issued_on: date().notNull(),
    /** Everything printed on it, so later changes to the shop or the order do not reach it. */
    document: jsonb().$type<InvoiceDocument>().notNull(),
    created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("invoice_number").on(t.kind, t.prefix, t.sequence),
    unique("invoice_credited_once").on(t.credits_id),
    uniqueIndex("invoice_one_open").on(t.order_id).where(sql`kind = 'invoice' and credited_at is null`),
    index("invoice_date").on(t.issued_on),
  ]
)
