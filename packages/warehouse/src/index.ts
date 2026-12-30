import { CommerceError, type CommerceModule } from "@mifanwy/framework"
import { fileURLToPath } from "node:url"
import { z } from "zod"
import { Warehouse } from "./service.ts"

declare module "@mifanwy/framework" {
  interface Services {
    warehouse: Warehouse
  }
}

/** Bins, receiving and pick lists. Remove it from the server's module list if you do not need it. */
export function warehouse(): CommerceModule {
  return {
    name: "warehouse",
    migrations: fileURLToPath(new URL("../migrations", import.meta.url)),

    setup(kernel) {
      const service = new Warehouse(kernel)
      kernel.provide("warehouse", service)
      kernel.on("order.confirmed", async ({ order_id }) => {
        try {
          await service.createPickList(order_id)
        } catch (error) {
          // Short bins, a repeated event or a quick cancel. Staff see orders that still wait.
          if (!(error instanceof CommerceError)) throw error
        }
      })
      kernel.on("order.canceled", ({ order_id }) => service.cancelForOrder(order_id))
      kernel.on("order.shipped", ({ order_id }) => service.finishForOrder(order_id))
    },

    routes(app, kernel) {
      const { warehouse: service, auth } = kernel.services
      const guard = { onRequest: auth.require("production") }
      const tag = (summary: string) => ({ summary, tags: ["Admin: warehouse"] })
      const Id = z.object({ id: z.string() })

      app.get("/admin/warehouse", { ...guard, schema: tag("Bins, pick lists and waiting orders") }, async () => {
        const [bins, pick_lists, waiting] = await Promise.all([service.listBins(), service.listPickLists(), service.waiting()])
        return { bins, pick_lists, waiting }
      })
      app.post(
        "/admin/warehouse/bins",
        { ...guard, schema: { ...tag("Add a bin"), body: z.object({ code: z.string().trim().min(1).max(40) }) } },
        async (req, reply) => {
          reply.status(201)
          return { bin: await service.addBin(req.body.code) }
        }
      )
      app.post(
        "/admin/warehouse/receive",
        {
          ...guard,
          schema: {
            ...tag("Receive stock into a bin"),
            body: z.object({ bin_id: z.string(), sku: z.string().trim().min(1), quantity: z.number().int().min(1).max(1_000_000) }),
          },
        },
        async (req) => {
          await service.receive(req.body.bin_id, req.body.sku, req.body.quantity)
          return { received: req.body.quantity }
        }
      )
      app.post(
        "/admin/warehouse/pick-lists",
        { ...guard, schema: { ...tag("Make a pick list for an order"), body: z.object({ order_id: z.string() }) } },
        async (req, reply) => {
          reply.status(201)
          return { pick_list: await service.createPickList(req.body.order_id) }
        }
      )
      app.post("/admin/warehouse/pick-lines/:id/pick", { ...guard, schema: { ...tag("Mark a line as picked"), params: Id } }, async (req) => {
        await service.pick(req.params.id)
        return { picked: true }
      })
    },
  }
}
