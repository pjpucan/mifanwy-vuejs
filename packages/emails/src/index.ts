import type {} from "@mifanwy/commerce"
import type { CommerceModule } from "@mifanwy/framework"
import { createTransport } from "nodemailer"
import { fileURLToPath } from "node:url"
import { z } from "zod"
import { emails as table } from "./schema.ts"
import { type EmailOptions, OrderEmails } from "./service.ts"

declare module "@mifanwy/framework" {
  interface Services {
    emails: OrderEmails
  }
}

export type Email = { to: string; reply_to?: string; subject: string; html: string; text: string }
/** Sends one message, or throws. Write another one of these to use a mail service's own API. */
export interface EmailSender {
  send(email: Email): Promise<void>
}

/** Works with any mail service that gives you SMTP details, such as Gmail, Brevo or Amazon SES. */
export function smtp(options: { url: string; from: string }): EmailSender {
  const transport = createTransport(options.url, { from: options.from })
  return {
    async send({ to, reply_to, subject, html, text }) {
      // The message is tried again after about 3 minutes, so a stuck server must give up sooner.
      let timer: NodeJS.Timeout | undefined
      const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("The mail server took too long")), 60_000) })
      await Promise.race([transport.sendMail({ to, replyTo: reply_to, subject, html, text }), late]).finally(() => clearTimeout(timer))
    },
  }
}

/** Writes to buyers when an order is confirmed, shipped or canceled, and to the shop about new ones. */
export function orderEmails(options: EmailOptions): CommerceModule {
  return {
    name: "emails",
    migrations: fileURLToPath(new URL("../migrations", import.meta.url)),

    setup(kernel) {
      const service = new OrderEmails(kernel, options)
      kernel.provide("emails", service)
      kernel.on("order.confirmed", async ({ order_id }) => {
        await service.queue(order_id, "confirmed")
        await service.queue(order_id, "shop_new_order")
      })
      kernel.on("order.shipped", ({ order_id }) => service.queue(order_id, "shipped"))
      // Nobody needs a message about an order that they left without paying.
      kernel.on("order.canceled", async ({ order_id, was_confirmed }) => { if (was_confirmed) await service.queue(order_id, "canceled") })
      kernel.on("payment.after_cancel", ({ order_id }) => service.queue(order_id, "shop_refund_needed"))
    },

    tasks: (kernel) => [() => kernel.services.emails.sendWaiting()],

    routes(app, kernel) {
      const { emails, auth } = kernel.services
      const guard = { onRequest: auth.require("orders") }
      const tag = (summary: string) => ({ summary, tags: ["Admin: emails"] })
      const Id = z.object({ id: z.string() })
      const One = Id.extend({ kind: z.enum(table.kind.enumValues) })

      app.get("/admin/orders/:id/emails", { ...guard, schema: { ...tag("List the messages about an order"), params: Id } }, async (req) => ({
        emails: await emails.list(req.params.id),
      }))
      app.post("/admin/orders/:id/emails/:kind/resend", { ...guard, schema: { ...tag("Send a message again"), params: One } }, async (req) => ({
        email: await emails.resend(req.params.id, req.params.kind),
      }))
      app.get("/admin/orders/:id/emails/:kind/preview", { ...guard, schema: { ...tag("See a message as a web page"), params: One } }, async (req, reply) =>
        reply
          .header("content-type", "text/html; charset=utf-8")
          .header("content-security-policy", "sandbox allow-popups; default-src 'none'; style-src 'unsafe-inline'")
          .send((await emails.compose(req.params.id, req.params.kind)).html)
      )
    },
  }
}
export type { EmailOptions }
export type { EmailData, WordChanges, Words } from "./templates.ts"
