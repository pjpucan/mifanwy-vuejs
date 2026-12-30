import { sql } from "drizzle-orm"
import { bigserial, index, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/** Events are saved in the same transaction as the change they describe, then delivered. */
export const events = pgTable(
  "event",
  {
    id: bigserial({ mode: "number" }).primaryKey(),
    name: text().notNull(),
    payload: jsonb().$type<Record<string, unknown>>().notNull(),
    created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    processed_at: timestamp({ withTimezone: true }),
    attempts: integer().notNull().default(0),
    next_attempt_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    last_error: text(),
  },
  (t) => [index("event_waiting").on(t.next_attempt_at).where(sql`processed_at IS NULL`)]
)
