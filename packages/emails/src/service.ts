import { type Kernel, newId, notFound } from "@mifanwy/framework"
import { and, asc, eq, sql } from "drizzle-orm"
import type { EmailSender } from "./index.ts"
import { type EmailKind, emails } from "./schema.ts"
import { moneyIn, render, type WordChanges } from "./templates.ts"

export type EmailOptions = {
  sender: EmailSender
  /** Gets a message for each new order. Buyers' replies go here too. */
  shopEmail?: string
  storefrontUrl: string | null
  /** Address of the admin, for links in messages to the shop. */
  adminUrl?: string
  /** Decides how amounts and dates are written, such as en-PH. */
  locale?: string
  /** Changes the words of any message. */
  words?: WordChanges
}
const MAX_ATTEMPTS = 7

export class OrderEmails {
  readonly #kernel: Kernel
  readonly #options: EmailOptions
  constructor(kernel: Kernel, options: EmailOptions) {
    this.#kernel = kernel
    this.#options = options
  }

  /** Puts a message in line. It is sent a moment later, so a slow mail server holds up nothing. */
  async queue(orderId: string, kind: EmailKind) {
    const order = await this.#kernel.services.orders.get(orderId)
    // Marketplaces write to their own buyers.
    if (!kind.startsWith("shop_") && order.channel_kind === "marketplace") return
    const to = kind.startsWith("shop_") ? this.#options.shopEmail : order.email
    if (!to) return
    await this.#kernel.db.insert(emails).values({ id: newId("mail"), order_id: orderId, kind, to }).onConflictDoNothing()
  }

  async compose(orderId: string, kind: EmailKind) {
    const { orders, content } = this.#kernel.services
    const [order, site] = await Promise.all([orders.get(orderId), content.getSiteForStore()])
    const { storefrontUrl, adminUrl, locale = "en", words } = this.#options
    const text = (value: unknown, otherwise: string) => (typeof value === "string" && value ? value : otherwise)
    const link = kind.startsWith("shop_")
      ? adminUrl && `${adminUrl}/#/orders/${orderId}`
      : storefrontUrl && `${storefrontUrl}/orders/${orderId}`
    return render(kind, {
      order, locale, link: link || null, money: moneyIn(order.currency, locale),
      store: { name: text(site?.settings.name, "Your store"), accent: text(site?.settings.accent, "#1b1f3b"), button: text(site?.settings.button, "#ffb020") },
    }, words)
  }

  /** Sends what is waiting, and returns how many went out. Several servers can run this at once. */
  async sendWaiting(limit = 20) {
    const { db } = this.#kernel
    let sent = 0
    for (let i = 0; i < limit; i++) {
      // Taking a message moves its next try ahead, so no other server sends it meanwhile.
      const [mail] = await db
        .update(emails)
        .set({ attempts: sql`${emails.attempts} + 1`, next_attempt_at: sql`now() + make_interval(mins => (2 ^ ${emails.attempts})::int + 2)` })
        .where(eq(emails.id, sql`(select id from ${emails} where status = 'waiting' and next_attempt_at <= now() order by next_attempt_at limit 1 for update skip locked)`))
        .returning()
      if (!mail) break
      try {
        const message = await this.compose(mail.order_id, mail.kind)
        await this.#options.sender.send({ to: mail.to, reply_to: mail.kind.startsWith("shop_") ? undefined : this.#options.shopEmail, ...message })
        await db.update(emails).set({ status: "sent", sent_at: sql`now()`, last_error: null }).where(eq(emails.id, mail.id))
        sent++
      } catch (error) {
        console.error(`Email ${mail.kind} for order ${mail.order_id} failed (attempt ${mail.attempts}):`, error)
        await db
          .update(emails)
          .set({ last_error: error instanceof Error ? error.message : String(error), ...(mail.attempts >= MAX_ATTEMPTS && { status: "failed" as const }) })
          .where(eq(emails.id, mail.id))
      }
    }
    return sent
  }

  list(orderId: string) {
    return this.#kernel.db.select().from(emails).where(eq(emails.order_id, orderId)).orderBy(asc(emails.created_at), asc(emails.id))
  }

  /** Sends a message again, to the address the order has now. */
  async resend(orderId: string, kind: EmailKind) {
    const order = await this.#kernel.services.orders.get(orderId)
    const to = kind.startsWith("shop_") ? this.#options.shopEmail : order.email
    const [mail] = await this.#kernel.db
      .update(emails)
      .set({ status: "waiting", attempts: 0, next_attempt_at: sql`now()`, last_error: null, ...(to && { to }) })
      .where(and(eq(emails.order_id, orderId), eq(emails.kind, kind)))
      .returning()
    if (!mail) throw notFound("Email")
    return mail
  }
}
