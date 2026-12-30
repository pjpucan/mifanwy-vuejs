import { formatMoney } from "@mifanwy/client"

export type InvoiceDocument = {
  title: string
  number: string
  issued_on: string
  order_number: number
  currency: string
  seller: { name: string; trade_name: string; tax_id: string; address: string }
  buyer: { name: string; tax_id: string; address: string }
  lines: { description: string; quantity: number; unit_price: number; total: number }[]
  /** Taken off the sum of the lines. Missing on invoices without one. */
  discount?: { code: string; amount: number }
  /** Null when the shop does not charge the tax. `net` plus `amount` is always the total. */
  tax: { name: string; rate_bps: number; net: number; amount: number } | null
  total: number
  withholding: { label: string; amount: number } | null
  notes: string[]
  permit: string
  /** On a credit note: what it takes back, and why. */
  credits: { number: string; issued_on: string; reason: string } | null
}



const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const multiline = (text: string) => escape(text).replaceAll("\n", "<br>")

/** A page that prints well on A4 or Letter. */
export function invoicePage(doc: InvoiceDocument, locale: string, sample = false) {
  const money = (amount: number) => escape(formatMoney(amount, doc.currency, locale))
  const day = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString(locale, { dateStyle: "long", timeZone: "UTC" })
  const sums: [string, string, boolean?][] = [
    ...(doc.discount ? [
      ["Total of the items", money(doc.total + doc.discount.amount)],
      [`Less: Discount (${doc.discount.code})`, money(doc.discount.amount)],
    ] as [string, string][] : []),
    ...(doc.tax ? [
      [`Sales subject to ${doc.tax.name}`, money(doc.tax.net)],
      [`${doc.tax.name} (${doc.tax.rate_bps / 100}%)`, money(doc.tax.amount)],
    ] as [string, string][] : []),
    [doc.tax ? `Total, ${doc.tax.name} included` : "Total", money(doc.total), !doc.withholding],
    ...(doc.withholding ? [
      [doc.withholding.label, money(doc.withholding.amount)],
      ["Amount due", money(doc.total - doc.withholding.amount), true],
    ] as [string, string, boolean?][] : []),
  ]
  return `<!doctype html>
<html lang="${escape(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escape(`${doc.title} ${doc.number}`)}</title>
<style>
@page{margin:16mm}*{box-sizing:border-box}
body{margin:0;background:#eceeed;color:#1b1d1c;font:15px/1.5 Arial,Helvetica,sans-serif}
main{max-width:800px;margin:24px auto;padding:40px;background:#fff}
header,.two{display:flex;flex-wrap:wrap;justify-content:space-between;gap:24px}
h1{margin:0;font-size:30px;line-height:1.2}h2{margin:0 0 4px;font-size:14px}p{margin:0}
.right{text-align:right}.number{font-size:18px;font-weight:bold}.two{margin:32px 0}.two>*{flex:1 1 220px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{padding:8px 0 8px 12px;text-align:right;vertical-align:top;border-bottom:1px solid #d5d9d7}
th:first-child,td:first-child{padding-left:0;text-align:left;overflow-wrap:anywhere}thead th{font-size:14px;border-bottom:2px solid #1b1d1c}
tfoot td,tfoot th{border:0;padding-block:4px;font-weight:normal;text-align:right}tfoot tr:first-child>*{padding-top:14px}tfoot .main>*{font-weight:bold;font-size:18px}
.note{margin-top:28px;font-weight:bold}.permit{margin-top:28px;padding-top:12px;border-top:1px solid #d5d9d7;font-size:13px}
.sample{margin-bottom:24px;padding:10px 14px;background:#fdf0c8;font-weight:bold}
@media(max-width:600px){main{margin:0;padding:20px}.right{text-align:left}}
@media print{body{background:#fff}main{margin:0;padding:0;max-width:none}tr{break-inside:avoid}}
</style></head><body><main>
${sample ? `<p class="sample">Sample. This is not an invoice.</p>` : ""}
<header><div><p class="number">${escape(doc.seller.name)}</p>${doc.seller.trade_name ? `<p>${escape(doc.seller.trade_name)}</p>` : ""}<p>${escape(doc.seller.tax_id)}</p><p>${multiline(doc.seller.address)}</p></div>
<div class="right"><h1>${escape(doc.title)}</h1><p class="number">No. ${escape(doc.number)}</p><p>${day(doc.issued_on)}</p></div></header>
<div class="two"><div><h2>Sold to</h2><p>${escape(doc.buyer.name)}</p>${doc.buyer.tax_id ? `<p>Tax number (TIN) ${escape(doc.buyer.tax_id)}</p>` : ""}<p>${multiline(doc.buyer.address)}</p></div>
<div>${doc.credits ? `<h2>Takes back invoice ${escape(doc.credits.number)}</h2><p>Issued ${day(doc.credits.issued_on)}</p><p>Reason: ${escape(doc.credits.reason)}</p>` : `<h2>Order</h2><p>${doc.order_number}</p>`}</div></div>
<table><thead><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>Amount</th></tr></thead>
<tbody>${doc.lines.map((l) => `<tr><td>${escape(l.description)}</td><td>${l.quantity}</td><td>${money(l.unit_price)}</td><td>${money(l.total)}</td></tr>`).join("")}</tbody>
<tfoot>${sums.map(([name, amount, main]) => `<tr${main ? ' class="main"' : ""}><th colspan="3" scope="row">${escape(name)}</th><td>${amount}</td></tr>`).join("")}</tfoot></table>
${doc.notes.map((n) => `<p class="note">${escape(n)}</p>`).join("")}
${doc.permit ? `<p class="permit">${multiline(doc.permit)}</p>` : ""}
</main></body></html>`
}

/** One row per document, for a bookkeeper. Credit notes are negative, so the columns add up. */
export function invoicesCsv(list: { kind: string; document: InvoiceDocument }[]) {
  // A cell that starts with one of these runs as a formula in Excel. Amounts are safe.
  const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`
  const rows = list.map(({ kind, document: d }) => {
    const sign = kind === "credit_note" ? -1 : 1
    const digits = new Intl.NumberFormat("en", { style: "currency", currency: d.currency }).resolvedOptions().maximumFractionDigits ?? 2
    const amount = (n: number) => (n ? (sign * n) / 10 ** digits : 0).toFixed(digits)
    return [
      cell(d.issued_on), cell(kind === "credit_note" ? "Credit note" : "Invoice"), cell(d.number), cell(String(d.order_number)),
      cell(d.credits?.number ?? ""), cell(d.buyer.name), cell(d.buyer.tax_id), cell(d.buyer.address.replaceAll("\n", ", ")), cell(d.currency.toUpperCase()),
      amount(d.tax?.net ?? 0), amount(d.tax?.amount ?? 0), amount(d.tax ? 0 : d.total), amount(d.total), amount(d.withholding?.amount ?? 0),
    ].join(",")
  })
  const head = "Date,Type,Number,Order,Takes back,Buyer,Buyer tax number,Buyer address,Currency,Taxed sales,Tax,Untaxed sales,Total,Withheld"
  // The mark at the start makes Excel read names with accents correctly.
  return `\uFEFF${[head, ...rows].join("\r\n")}\r\n`
}
