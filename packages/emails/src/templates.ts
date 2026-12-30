import { formatMoney } from "@mifanwy/client"
import type { Services } from "@mifanwy/framework"
import { readableOn } from "@mifanwy/commerce/sections"
import type { EmailKind } from "./schema.ts"

export type Order = Awaited<ReturnType<Services["orders"]["get"]>>
export type EmailData = {
  order: Order
  store: { name: string; accent: string; button: string }
  /** The buyer's page for this order, or the shop's page in the admin. */
  link: string | null
  locale: string
  /** Writes an amount in the order's currency. */
  money: (amount: number) => string
}
export type Words = { subject: string; heading: string; message: string; button: string }
export type WordChanges = { [K in EmailKind]?: (data: EmailData) => Partial<Words> }

const paymentLine = ({ order, locale, money }: EmailData) => {
  if (order.payment_status === "on_delivery") return ` Please have ${money(order.total)} in cash ready for the courier.`
  if (order.payment_status !== "on_terms" || !order.due_at) return ""
  return ` Your invoice of ${money(order.total)} is due on ${order.due_at.toLocaleDateString(locale, { dateStyle: "long" })}.`
}
const wasPaid = (order: Order) => order.total > 0 && order.payments.some((p) => p.status === "paid" || p.status === "refunded")

const words: Record<EmailKind, (data: EmailData) => Words> = {
  confirmed: (d) => ({
    subject: `Order ${d.order.number} is confirmed`,
    heading: "Thank you for your order",
    message: `We have your order and are getting it ready.${paymentLine(d)}`,
    button: "See your order",
  }),
  shipped: (d) => ({
    subject: `Order ${d.order.number} is on its way`,
    heading: "Your order is on its way",
    message: `${d.order.tracking ? `The tracking number is ${d.order.tracking}.` : "We gave your parcel to the courier."}${d.order.payment_status === "on_delivery" ? paymentLine(d) : ""}`,
    button: "See your order",
  }),
  canceled: (d) => ({
    subject: `Order ${d.order.number} was canceled`,
    heading: "Your order was canceled",
    message: wasPaid(d.order)
      ? `We are returning ${d.money(d.order.total)} the same way you paid. How soon you see it depends on your bank or wallet.`
      : "You were not charged.",
    button: "See your order",
  }),
  shop_new_order: (d) => ({
    subject: `New order ${d.order.number}, ${d.money(d.order.total)}`,
    heading: `New order from ${d.order.shipping_address?.name ?? d.order.email ?? "a buyer"}`,
    message: {
      paid: "It is paid.", on_delivery: "The courier collects the cash.", on_terms: "The buyer pays by invoice.", unpaid: "", refunded: "",
    }[d.order.payment_status],
    button: "Open the order",
  }),
  shop_refund_needed: (d) => ({
    subject: `Order ${d.order.number} needs a refund`,
    heading: "A canceled order was paid",
    message: `${d.money(d.order.total)} arrived after order ${d.order.number} was canceled. Open the order and press Refund.`,
    button: "Open the order",
  }),
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Mail programs know little CSS, so this uses tables and inline styles on purpose. */
export function render(kind: EmailKind, data: EmailData, changes: WordChanges = {}) {
  const { order, store, link, money } = data
  const { subject, heading, message, button } = { ...words[kind](data), ...changes[kind]?.(data) }
  const address = order.shipping_address
  const lines = order.lines.map((l) => ({
    what: `${l.quantity} x ${l.title}`,
    more: [Object.values(l.options).join(", "), l.customization_summary].filter(Boolean).join(". "),
    total: money(l.total),
  }))
  const sums: [string, string][] = [
    ...(order.discount ? [[`Discount ${order.discount_code}`, `-${money(order.discount)}`] as [string, string]] : []),
    ["Delivery", order.shipping ? money(order.shipping) : "Free"], ["Total", money(order.total)],
  ]
  const deliver = address
    ? [address.name, address.line1, address.line2, [address.city, address.region, address.postal_code].filter(Boolean).join(" "), address.phone].filter((x): x is string => !!x)
    : []

  const cell = "padding:10px 0;border-bottom:1px solid #e4e6e5;vertical-align:top"
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(subject)}</title></head>
<body style="margin:0;background:#f3f4f3;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1b1d1c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff">
<tr><td style="padding:18px 28px;background:${store.accent};color:${readableOn(store.accent)};font-size:18px;font-weight:bold">${escape(store.name)}</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.25">${escape(heading)}</h1>
<p style="margin:0 0 20px">${escape(message)}</p>
${link ? `<p style="margin:0 0 28px"><a href="${escape(link)}" style="display:inline-block;padding:12px 22px;background:${store.button};color:${readableOn(store.button, store.accent)};text-decoration:none;font-weight:bold">${escape(button)}</a></p>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td colspan="2" style="padding:0 0 4px;font-weight:bold;border-bottom:1px solid #e4e6e5">Order ${order.number}</td></tr>
${lines.map((l) => `<tr><td style="${cell}">${escape(l.what)}${l.more ? `<br><span style="color:#5c625f;font-size:14px">${escape(l.more)}</span>` : ""}</td><td align="right" style="${cell};white-space:nowrap">${escape(l.total)}</td></tr>`).join("\n")}
${sums.map(([name, amount]) => `<tr><td style="padding:8px 0 0${name === "Total" ? ";font-weight:bold" : ""}">${name}</td><td align="right" style="padding:8px 0 0;white-space:nowrap${name === "Total" ? ";font-weight:bold" : ""}">${escape(amount)}</td></tr>`).join("\n")}
</table>
${deliver.length ? `<p style="margin:28px 0 0"><strong>Deliver to</strong><br>${deliver.map(escape).join("<br>")}</p>` : ""}
</td></tr></table></td></tr></table></body></html>`

  const text = [
    heading, "", message, ...(link ? ["", `${button}: ${link}`] : []), "", `Order ${order.number}`,
    ...lines.map((l) => `${l.what}${l.more ? ` (${l.more})` : ""}: ${l.total}`),
    ...sums.map(([name, amount]) => `${name}: ${amount}`),
    ...(deliver.length ? ["", "Deliver to", ...deliver] : []), "", store.name,
  ].join("\n")
  return { subject, html, text }
}

export const moneyIn = (currency: string, locale: string) => (amount: number) => formatMoney(amount, currency, locale)
