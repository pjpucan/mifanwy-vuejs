import { connect } from "@mifanwy/framework"
import fastifyStatic from "@fastify/static"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { createApp } from "./app.ts"
import { appOptions, env } from "./config.ts"

const { db, close } = connect(env.DATABASE_URL)
const { app, kernel } = await createApp(db, appOptions)
await kernel.migrate()

const adminBuild = fileURLToPath(new URL("../../admin/dist", import.meta.url))
if (existsSync(adminBuild)) {
  await app.register(fastifyStatic, { root: adminBuild, prefix: "/dashboard/" })
  app.get("/dashboard", { schema: { hide: true } as object }, (_req, reply) => reply.redirect("/dashboard/"))
}

await app.listen({ port: env.PORT, host: env.HOST })
kernel.start([() => kernel.deliverEvents(), () => kernel.services.orders.expireUnpaid(env.UNPAID_ORDER_MINUTES)])
console.log(`API docs: http://localhost:${env.PORT}/docs\nAdmin:    http://localhost:${env.PORT}/dashboard/`)

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await app.close()
    await kernel.stop()
    await close()
    process.exit(0)
  })
}
