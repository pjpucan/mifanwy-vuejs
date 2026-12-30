import type {} from "@mifanwy/commerce"
import type { CommerceModule } from "@mifanwy/framework"
import type { FastifyReply } from "fastify"
import { fileURLToPath } from "node:url"
import { z } from "zod"
import { invoicePage, invoicesCsv } from "./document.ts"
import type { invoices as table } from "./schema.ts"
import { Invoices, Settings } from "./service.ts"
import { anywhere, countries, type Country } from "./settings.ts"

declare module "@mifanwy/framework" {
  interface Services {
    invoices: Invoices
  }
}

export type InvoiceOptions = {
  currency: string
  /** Decides how amounts and dates are written, such as en-PH. */
  locale?: string
  /** A two-letter code this add-on knows, or rules of your own. Without it, the shop owner fills in everything. */
  country?: string | Country
}

/** Numbered invoices with the tax inside each sale. Nothing is issued until the owner turns it on. */
export function invoices({ currency, locale = "en", country }: InvoiceOptions): CommerceModule {
  const rules = typeof country === "string" ? (countries[country.toUpperCase()] ?? anywhere) : (country ?? anywhere)
  return {
    name: "invoices",
    migrations: fileURLToPath(new URL("../migrations", import.meta.url)),

    setup(kernel) {
      const service = new Invoices(kernel, rules)
      kernel.provide("invoices", service)
      kernel.on("order.confirmed", ({ order_id }) => service.after("confirmed", order_id))
      kernel.on("order.shipped", ({ order_id }) => service.after("shipped", order_id))
      kernel.on("order.canceled", ({ order_id }) => service.afterEnd(order_id, "The order was canceled"))
      kernel.on("order.returned", ({ order_id }) => service.afterEnd(order_id, "The parcel came back unpaid"))
    },

    routes(app, kernel) {
      const { invoices, auth } = kernel.services
      const orders = { onRequest: auth.require("orders") }
      const owner = { onRequest: auth.require("settings") }
      const tag = (summary: string) => ({ summary, tags: ["Admin: invoices"] })
      const storeTag = (summary: string) => ({ summary, tags: ["Store: invoices"] })
      const Id = z.object({ id: z.string() })
      const Month = z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/) })
      const page = (reply: FastifyReply, html: string) =>
        reply
          .header("content-type", "text/html; charset=utf-8")
          .header("content-security-policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'")
          .header("cache-control", "private, no-store").header("referrer-policy", "no-referrer")
          .send(html)
      const short = (i: typeof table.$inferSelect) => ({
        id: i.id, kind: i.kind, number: i.document.number, issued_on: i.issued_on, total: i.document.total, currency: i.document.currency,
        tax: i.document.tax, credited: i.credited_at !== null,
      })
      const forStaff = (i: typeof table.$inferSelect) => ({ ...short(i), order_id: i.order_id, order_number: i.document.order_number, buyer: i.document.buyer })

      app.get("/store/tax", { schema: storeTag("Get the tax that prices include, or null") }, async () => ({ tax: await invoices.taxForStore() }))
      app.get("/store/orders/:id/invoices", { schema: { ...storeTag("List an order's invoices by its secret id"), params: Id } }, async (req) => ({
        invoices: (await invoices.forOrder(req.params.id)).map(short),
      }))
      app.get("/store/orders/:id/invoices/:invoiceId", { schema: { ...storeTag("See an invoice as a web page"), params: Id.extend({ invoiceId: z.string() }) } }, async (req, reply) =>
        page(reply, invoicePage((await invoices.get(req.params.invoiceId, req.params.id)).document, locale))
      )

      app.get("/admin/invoice-settings", { ...orders, schema: tag("Get the invoice settings") }, () => invoices.getSettings())
      app.put(
        "/admin/invoice-settings",
        {
          ...owner,
          schema: {
            ...tag("Change the invoice settings"),
            body: z.object({
              settings: Settings,
              next_invoice: z.number().int().min(1).max(999_999_999).optional(), next_credit_note: z.number().int().min(1).max(999_999_999).optional(),
            }),
          },
        },
        async ({ body: { settings, ...next } }) => invoices.saveSettings(settings, next)
      )
      app.get("/admin/invoice-sample", { ...orders, schema: tag("See a sample with the saved settings") }, async (_req, reply) =>
        page(reply, invoicePage(await invoices.sample(currency), locale, true))
      )
      app.get("/admin/invoices", { ...orders, schema: { ...tag("List a month's invoices and credit notes"), querystring: Month } }, async (req) => ({
        invoices: (await invoices.inMonth(req.query.month)).map(forStaff), missing: await invoices.missing(),
      }))
      app.get(
        "/admin/invoices/export",
        { ...orders, schema: { ...tag("Download a month as a CSV or JSON file"), querystring: Month.extend({ format: z.enum(["csv", "json"]).default("csv") }) } },
        async (req, reply) => {
          const { month, format } = req.query
          const list = await invoices.inMonth(month)
          return reply
            .header("content-disposition", `attachment; filename="invoices-${month}.${format}"`)
            .header("content-type", format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8")
            .send(format === "csv" ? invoicesCsv(list) : JSON.stringify(list.map(({ kind, document }) => ({ kind, ...document })), null, 2))
        }
      )
      app.get("/admin/invoices/:id", { ...orders, schema: { ...tag("See an invoice as a web page"), params: Id } }, async (req, reply) =>
        page(reply, invoicePage((await invoices.get(req.params.id)).document, locale))
      )
      app.post(
        "/admin/invoices/:id/credit",
        { ...orders, schema: { ...tag("Take an invoice back with a credit note"), params: Id, body: z.object({ reason: z.string().trim().min(3).max(200) }) } },
        async (req) => ({ invoice: forStaff(await invoices.credit(req.params.id, req.body.reason)) })
      )
      app.get("/admin/orders/:id/invoices", { ...orders, schema: { ...tag("List an order's invoices"), params: Id } }, async (req) => ({
        enabled: (await invoices.getSettings()).settings.enabled, invoices: (await invoices.forOrder(req.params.id)).map(forStaff),
      }))
      app.post(
        "/admin/orders/:id/invoices",
        {
          ...orders,
          schema: {
            ...tag("Issue an invoice for an order"), params: Id,
            body: z.object({
              /** Leave out to use the company or the delivery address. */
              buyer: z.object({ name: z.string().trim().min(1).max(200), tax_id: z.string().trim().max(60), address: z.string().trim().max(400) }).optional(),
              withheld: z.number().int().min(0).optional(),
            }),
          },
        },
        async (req, reply) => {
          reply.status(201)
          return { invoice: forStaff((await invoices.issue(req.params.id, req.body))!) }
        }
      )
    },
  }
}
export type { InvoiceDocument } from "./document.ts"
export { anywhere, countries, philippines } from "./settings.ts"
export type { Country, InvoiceSettings } from "./settings.ts"
