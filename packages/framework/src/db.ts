import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import pg from "pg"

type Database = NodePgDatabase<Record<string, never>>
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0]
/** Either the pool or an open transaction. Service functions accept both. */
export type Db = Database | Tx

export function connect(url: string) {
  const pool = new pg.Pool({ connectionString: url, max: 10 })
  // An idle connection dropped by PostgreSQL must not take the whole server down.
  pool.on("error", (error) => console.error("Database connection lost:", error.message))
  const db: Database = drizzle(pool)
  return { db, close: () => pool.end() }
}
export type Connection = ReturnType<typeof connect>

/** Each module keeps its own migration history, so add-ons can be upgraded separately. */
export async function runMigrations(db: Connection["db"], moduleName: string, folder: string) {
  await migrate(db, { migrationsFolder: folder, migrationsTable: `migrations_${moduleName}` })
}
