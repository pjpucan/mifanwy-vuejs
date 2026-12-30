import { z } from "zod"

const line = (max = 200) => z.string().trim().max(max)

export const Settings = z.object({
  enabled: z.boolean(),
  registered_name: line(),
  trade_name: line(),
  tax_id: line(60),
  address: line(400),
  /** Whether the shop charges VAT or a similar tax. Prices in the shop already include it. */
  registered: z.boolean(),
  tax_name: line(20).min(1),
  /** 1200 is 12%. */
  rate_bps: z.number().int().min(0).max(5000),
  /** Printed in front of the tax number. */
  registered_label: line(60),
  unregistered_label: line(60),
  title: line(60).min(1),
  credit_note_title: line(60).min(1),
  prefix: line(10).regex(/^[A-Za-z0-9-]*$/, "Use letters, numbers and dashes"),
  credit_note_prefix: line(10).regex(/^[A-Za-z0-9-]*$/, "Use letters, numbers and dashes"),
  /** The last number that the tax office approved. Null means there is no limit. */
  last_number: z.number().int().min(1).max(999_999_999).nullable(),
  /** Permit or approval details, printed at the bottom. */
  permit: line(1000),
  /** Printed on every invoice of a shop that does not charge the tax. */
  unregistered_note: line(300),
  credit_note_note: line(300),
  /** When set, invoices have this line for tax that the buyer holds back. */
  withholding_label: line(60),
  issue_on: z.enum(["confirmed", "shipped", "by_hand"]),
  /** Whether the shop also invoices items that belong to other vendors on the site. */
  vendor_items: z.boolean(),
})
export type InvoiceSettings = z.output<typeof Settings>

export type Country = {
  /** What the shop starts with. The owner can change all of it in the admin. */
  start: Partial<InvoiceSettings>
  /** Decides which day an invoice belongs to. */
  timezone: string
  /** Invoices cannot be turned on before the permit details are filled in. */
  permit_needed?: string
  tax_id_format?: { pattern: RegExp; hint: string }
}

const general: InvoiceSettings = {
  enabled: false, registered_name: "", trade_name: "", tax_id: "", address: "", registered: false, tax_name: "VAT", rate_bps: 0,
  registered_label: "VAT number", unregistered_label: "Tax number", title: "Invoice", credit_note_title: "Credit note",
  prefix: "", credit_note_prefix: "CN-", last_number: null, permit: "", unregistered_note: "", credit_note_note: "",
  withholding_label: "", issue_on: "shipped", vendor_items: false,
}
export const startingSettings = (country: Country): InvoiceSettings => ({ ...general, ...country.start })

/**
 * Starting values, not tax advice. They follow the BIR's RR 7-2024 (contents of an invoice),
 * RMC 77-2024 (sample invoices), RR 6-2026 (withholding line) and RMC 98-2026 (electronic invoices).
 * Have an accountant check them before a shop relies on them.
 */
export const philippines: Country = {
  timezone: "Asia/Manila",
  permit_needed: "Add the details of your BIR permit first. The BIR must approve this system before it may issue invoices.",
  tax_id_format: { pattern: /^\d{3}-?\d{3}-?\d{3}-?\d{3,5}$/, hint: "Write the TIN with its branch code, such as 123-456-789-00000" },
  start: {
    tax_name: "VAT", rate_bps: 1200, registered_label: "VAT Reg. TIN", unregistered_label: "Non-VAT Reg. TIN",
    credit_note_title: "Credit Note",
    unregistered_note: "THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.",
    credit_note_note: "THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.",
    withholding_label: "Less: Withholding Tax",
  },
}
export const countries: Record<string, Country> = { PH: philippines }
export const anywhere: Country = { timezone: "UTC", start: {} }
