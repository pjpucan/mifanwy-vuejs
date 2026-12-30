import { sql } from "drizzle-orm"
import { index, integer, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core"

export const emails = pgTable(
  "order_email",
  {
    id: text().primaryKey(),
    order_id: text().notNull(),
    kind: text({ enum: ["confirmed", "shipped", "canceled", "shop_new_order", "shop_refund_needed"] }).notNull(),
    to: text().notNull(),
    status: text({ enum: ["waiting", "sent", "failed"] }).notNull().default("waiting"),
    attempts: integer().notNull().default(0),
    next_attempt_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    last_error: text(),
    created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    sent_at: timestamp({ withTimezone: true }),
  },
  // An event can arrive twice. This keeps the second one from mailing the buyer again.
  (t) => [unique("order_email_once").on(t.order_id, t.kind), index("order_email_waiting").on(t.next_attempt_at).where(sql`status = 'waiting'`)]
)
export type EmailKind = (typeof emails.$inferSelect)["kind"]
