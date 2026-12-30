import { schema } from "@mifanwy/commerce"
import { CommerceError, conflict, type Db, type Kernel, newId, notFound, type Services } from "@mifanwy/framework"
import { and, asc, desc, eq, gte, inArray, isNull, lt, notExists, sql } from "drizzle-orm"
import { taxInside } from "@mifanwy/client"
import type { InvoiceDocument } from "./document.ts"
import { invoices, settings } from "./schema.ts"
import { type Country, type InvoiceSettings, Settings, startingSettings } from "./settings.ts"

type Order = Awaited<ReturnType<Services["orders"]["get"]>>
export type Buyer = { name: string; tax_id: string; address: string }
const { orders, orderLines, companies } = schema
const written = (prefix: string, n: number) => `${prefix}${String(n).padStart(6, "0")}`

export class Invoices {
  readonly #kernel: Kernel
  readonly #country: Country
  constructor(kernel: Kernel, country: Country) {
    this.#kernel = kernel
    this.#country = country
  }

  async #row(db: Db = this.#kernel.db) {
    const [row] = await db.select().from(settings)
    // New settings may have been added since the row was saved.
    return row ? { ...row, data: { ...startingSettings(this.#country), ...row.data } } : null
  }

  async #lock(tx: Db) {
    const [row] = await tx.select({ id: settings.id }).from(settings).for("update")
    const found = row && (await this.#row(tx))
    if (!found?.data.enabled) throw conflict("invoices_off", "Invoices are not turned on. The owner can do that under Invoices, Settings.")
    return found
  }

  async getSettings() {
    const row = await this.#row()
    return {
      settings: row?.data ?? startingSettings(this.#country),
      next_invoice: row?.next_invoice ?? 1, next_credit_note: row?.next_credit_note ?? 1,
      permit_needed: this.#country.permit_needed ?? null, tax_id_hint: this.#country.tax_id_format?.hint ?? null,
    }
  }

  async saveSettings(data: InvoiceSettings, next: { next_invoice?: number; next_credit_note?: number }) {
    if (data.enabled) {
      for (const [value, name] of [[data.registered_name, "registered name"], [data.tax_id, "tax number"], [data.address, "registered address"]]) {
        if (!value) throw new CommerceError("settings_missing", `Fill in the ${name} before you turn invoices on`)
      }
      const format = this.#country.tax_id_format
      if (format && !format.pattern.test(data.tax_id)) throw new CommerceError("bad_tax_id", format.hint)
      if (this.#country.permit_needed && !data.permit) throw new CommerceError("permit_needed", this.#country.permit_needed)
      if (data.registered && !data.rate_bps) throw new CommerceError("rate_missing", `Fill in the ${data.tax_name} rate`)
    }
    await this.#kernel.db.transaction(async (tx) => {
      await tx.insert(settings).values({ id: "invoices", data }).onConflictDoNothing()
      const [row] = await tx.select().from(settings).for("update")
      for (const [kind, prefix, wanted] of [
        ["invoice", data.prefix, next.next_invoice ?? row!.next_invoice],
        ["credit_note", data.credit_note_prefix, next.next_credit_note ?? row!.next_credit_note],
      ] as const) {
        const [used] = await tx.select({ last: sql<number>`coalesce(max(${invoices.sequence}), 0)::int` }).from(invoices)
          .where(and(eq(invoices.kind, kind), eq(invoices.prefix, prefix)))
        if (wanted <= used!.last) throw conflict("number_used", `Number ${written(prefix, used!.last)} is already used. The next one must be higher.`)
      }
      await tx.update(settings).set({ data, ...next, enabled_at: data.enabled ? (row!.enabled_at ?? sql`now()`) : null })
    })
    return this.getSettings()
  }

  /** What a storefront may show at checkout. Null when the shop charges no tax or has not set this up. */
  async taxForStore() {
    const s = (await this.#row())?.data
    return s?.enabled && s.registered ? { name: s.tax_name, rate_bps: s.rate_bps } : null
  }

  async #buyer(order: Order): Promise<Buyer> {
    const a = order.shipping_address
    const [company] = order.company_id ? await this.#kernel.db.select().from(companies).where(eq(companies.id, order.company_id)) : []
    return {
      name: company?.name ?? a?.name ?? "", tax_id: company?.tax_id ?? "",
      address: a ? [a.line1, a.line2, [a.city, a.region, a.postal_code].filter(Boolean).join(" ")].filter(Boolean).join("\n") : "",
    }
  }

  #write(s: InvoiceSettings, order: Order, buyer: Buyer, withheld: number): Omit<InvoiceDocument, "number" | "issued_on"> {
    const tax = s.registered ? taxInside(order.total, { name: s.tax_name, rate_bps: s.rate_bps }) : 0
    return {
      title: s.title, order_number: order.number, currency: order.currency, buyer,
      seller: {
        name: s.registered_name, trade_name: s.trade_name, address: s.address,
        tax_id: `${s.registered ? s.registered_label : s.unregistered_label} ${s.tax_id}`.trim(),
      },
      lines: [
        ...order.lines.map((l) => ({
          description: [l.title, Object.values(l.options).join(", "), l.customization_summary].filter(Boolean).join(", "),
          quantity: l.quantity, unit_price: l.unit_price + l.customization_unit_price, total: l.total,
        })),
        ...(order.shipping ? [{ description: `Delivery, ${order.shipping_name}`, quantity: 1, unit_price: order.shipping, total: order.shipping }] : []),
      ],
      ...(order.discount && { discount: { code: order.discount_code ?? "", amount: order.discount } }),
      tax: s.registered ? { name: s.tax_name, rate_bps: s.rate_bps, net: order.total - tax, amount: tax } : null,
      total: order.total,
      withholding: s.withholding_label ? { label: s.withholding_label, amount: withheld } : null,
      notes: s.registered || !s.unregistered_note ? [] : [s.unregistered_note],
      permit: s.permit, credits: null,
    }
  }

  #today() {
    // Swedish dates are written as 2026-12-31.
    return new Date().toLocaleDateString("sv-SE", { timeZone: this.#country.timezone })
  }

  async issue(orderId: string, { buyer, withheld = 0, automatic = false }: { buyer?: Buyer; withheld?: number; automatic?: boolean } = {}) {
    const order = await this.#kernel.services.orders.get(orderId)
    const to = buyer ?? (await this.#buyer(order))
    return this.#kernel.db.transaction(async (tx) => {
      const { data: s, next_invoice } = await this.#lock(tx)
      const before = await tx.select().from(invoices).where(and(eq(invoices.order_id, orderId), eq(invoices.kind, "invoice")))
      // An event can arrive twice, and staff may already have issued or corrected this one by hand.
      if (automatic && before.length) return null
      if (before.some((i) => !i.credited_at)) throw conflict("already_invoiced", "This order already has an invoice")
      const [now] = await tx.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId)).for("update")
      if (now?.status !== "confirmed" && now?.status !== "shipped") throw conflict("no_invoice", `An order that is ${now?.status} gets no invoice`)
      if (!s.vendor_items && order.lines.some((l) => l.vendor_id)) {
        throw conflict("vendor_items", "This order has items of another vendor, and the settings say that vendors invoice their own items")
      }
      if (withheld > order.total) throw new CommerceError("too_much_withheld", "The tax held back is more than the total")
      if (withheld && !s.withholding_label) throw new CommerceError("no_withholding", "The settings have no line for tax held back")
      if (s.last_number !== null && next_invoice > s.last_number) {
        throw conflict("numbers_finished", `Invoice number ${written(s.prefix, s.last_number)} was the last approved one. Add the new approval in the settings.`)
      }
      const issued_on = this.#today()
      const [invoice] = await tx.insert(invoices).values({
        id: newId("inv"), kind: "invoice", prefix: s.prefix, sequence: next_invoice, order_id: orderId, issued_on,
        document: { ...this.#write(s, order, to, withheld), number: written(s.prefix, next_invoice), issued_on },
      }).returning()
      await tx.update(settings).set({ next_invoice: next_invoice + 1 })
      return invoice!
    })
  }

  /** Takes a whole invoice back. */
  async credit(invoiceId: string, reason: string) {
    return this.#kernel.db.transaction(async (tx) => {
      const { data: s, next_credit_note } = await this.#lock(tx)
      const [invoice] = await tx.select().from(invoices).where(and(eq(invoices.id, invoiceId), eq(invoices.kind, "invoice")))
      if (!invoice) throw notFound("Invoice")
      if (invoice.credited_at) throw conflict("already_credited", "This invoice was already taken back")
      const issued_on = this.#today()
      const old = invoice.document
      const [note] = await tx.insert(invoices).values({
        id: newId("inv"), kind: "credit_note", prefix: s.credit_note_prefix, sequence: next_credit_note, order_id: invoice.order_id,
        credits_id: invoice.id, issued_on,
        document: {
          ...old, title: s.credit_note_title, number: written(s.credit_note_prefix, next_credit_note), issued_on, permit: s.permit,
          notes: s.credit_note_note ? [s.credit_note_note] : [], credits: { number: old.number, issued_on: old.issued_on, reason },
        },
      }).returning()
      await tx.update(invoices).set({ credited_at: sql`now()` }).where(eq(invoices.id, invoice.id))
      await tx.update(settings).set({ next_credit_note: next_credit_note + 1 })
      return note!
    })
  }

  /** Runs after an order moves on. A settings problem must not hold up the rest of the shop. */
  async #quietly(orderId: string, work: () => Promise<unknown>) {
    try {
      await work()
    } catch (error) {
      if (!(error instanceof CommerceError)) throw error
      console.error(`No invoice was made for order ${orderId}: ${error.message}`)
    }
  }
  async after(step: "confirmed" | "shipped", orderId: string) {
    const s = (await this.#row())?.data
    if (s?.enabled && s.issue_on === step) await this.#quietly(orderId, () => this.issue(orderId, { automatic: true }))
  }
  async afterEnd(orderId: string, reason: string) {
    const [open] = await this.#kernel.db.select().from(invoices)
      .where(and(eq(invoices.order_id, orderId), eq(invoices.kind, "invoice"), isNull(invoices.credited_at)))
    if (open) await this.#quietly(orderId, () => this.credit(open.id, reason))
  }

  forOrder(orderId: string) {
    return this.#kernel.db.select().from(invoices).where(eq(invoices.order_id, orderId)).orderBy(asc(invoices.created_at))
  }

  async get(id: string, orderId?: string) {
    const [found] = await this.#kernel.db.select().from(invoices)
      .where(and(eq(invoices.id, id), orderId === undefined ? undefined : eq(invoices.order_id, orderId)))
    if (!found) throw notFound("Invoice")
    return found
  }

  /** Every document of one month, such as 2026-12. */
  inMonth(month: string) {
    const start = `${month}-01`
    return this.#kernel.db.select().from(invoices)
      .where(and(gte(invoices.issued_on, start), lt(invoices.issued_on, sql`(${start}::date + interval '1 month')::date`)))
      .orderBy(desc(invoices.kind), asc(invoices.prefix), asc(invoices.sequence))
  }

  /** Orders that should have an invoice by now, with the reason left for staff to see when they issue it. */
  async missing() {
    const row = await this.#row()
    if (!row?.data.enabled || !row.enabled_at || row.data.issue_on === "by_hand") return []
    const { db } = this.#kernel
    const open = db.select({ one: sql`1` }).from(invoices)
      .where(and(eq(invoices.order_id, orders.id), eq(invoices.kind, "invoice"), isNull(invoices.credited_at)))
    const vendors = db.select({ one: sql`1` }).from(orderLines).where(and(eq(orderLines.order_id, orders.id), sql`${orderLines.vendor_id} is not null`))
    return db.select({ id: orders.id, number: orders.number, total: orders.total, currency: orders.currency }).from(orders)
      .where(and(
        inArray(orders.status, row.data.issue_on === "shipped" ? ["shipped"] : ["confirmed", "shipped"]),
        gte(orders.created_at, row.enabled_at), notExists(open), row.data.vendor_items ? undefined : notExists(vendors),
      ))
      .orderBy(asc(orders.number)).limit(100)
  }

  /** Shows what the saved settings look like, with an invented order. */
  async sample(currency: string): Promise<InvoiceDocument> {
    const { settings: s, next_invoice } = await this.getSettings()
    const total = 1120_00
    const tax = s.registered ? taxInside(total, { name: s.tax_name, rate_bps: s.rate_bps }) : 0
    return {
      title: s.title, number: written(s.prefix, next_invoice), issued_on: this.#today(), order_number: 1, currency,
      seller: { name: s.registered_name || "Your registered name", trade_name: s.trade_name, address: s.address || "Your registered address", tax_id: `${s.registered ? s.registered_label : s.unregistered_label} ${s.tax_id}`.trim() },
      buyer: { name: "Sample Buyer", tax_id: "", address: "1 Sample Street" },
      lines: [{ description: "Sample item", quantity: 2, unit_price: total / 2, total }],
      tax: s.registered ? { name: s.tax_name, rate_bps: s.rate_bps, net: total - tax, amount: tax } : null, total,
      withholding: s.withholding_label ? { label: s.withholding_label, amount: 0 } : null,
      notes: s.registered || !s.unregistered_note ? [] : [s.unregistered_note], permit: s.permit, credits: null,
    }
  }
}
export { Settings }
