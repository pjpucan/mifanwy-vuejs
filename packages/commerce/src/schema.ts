import { sql } from "drizzle-orm"
import type { PageContent, Section } from "./sections.ts"
import {
  boolean, check, index, integer, json, jsonb, pgTable, primaryKey, serial, text, timestamp, unique, uniqueIndex,
} from "drizzle-orm/pg-core"

const time = () => timestamp({ withTimezone: true })
const createdAt = () => time().notNull().defaultNow()

// ---- Sellers and buyers ----

/** A seller on the store. Products with no vendor belong to the store itself. */
export const vendors = pgTable("vendor", {
  id: text().primaryKey(),
  name: text().notNull(),
  handle: text().notNull().unique(),
  /** The store's share of each sale: 1000 is 10%. */
  commission_bps: integer().notNull().default(0),
  created_at: createdAt(),
})

/** Buyers who get their own prices, such as wholesale. */
export const priceGroups = pgTable("price_group", {
  id: text().primaryKey(),
  name: text().notNull().unique(),
})

/** A business buyer (B2B). */
export const companies = pgTable("company", {
  id: text().primaryKey(),
  name: text().notNull(),
  tax_id: text(),
  price_group_id: text().references(() => priceGroups.id),
  /** Days to pay after ordering. Null means the company pays at checkout. */
  payment_terms_days: integer(),
  created_at: createdAt(),
})

// ---- Catalog ----

export type ProductOption = { name: string; values: { value: string; swatch?: string }[] }

export const products = pgTable("product", {
  id: text().primaryKey(),
  handle: text().notNull().unique(),
  title: text().notNull(),
  brand: text(),
  description: text().notNull().default(""),
  status: text({ enum: ["draft", "published"] }).notNull().default("draft"),
  options: jsonb().$type<ProductOption[]>().notNull(),
  /** Addresses of its pictures. The first one is the main picture. */
  images: jsonb().$type<string[]>().notNull().default([]),
  vendor_id: text().references(() => vendors.id),
  created_at: createdAt(),
})

export const variants = pgTable(
  "variant",
  {
    id: text().primaryKey(),
    product_id: text().notNull().references(() => products.id, { onDelete: "cascade" }),
    sku: text().notNull().unique(),
    /** For example { Colour: "Black", Size: "M" }. `json` keeps this order, `jsonb` would not. */
    options: json().$type<Record<string, string>>().notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [index("variant_product").on(t.product_id)]
)

/** Amounts are in the smallest unit of the currency, such as cents. */
export const prices = pgTable(
  "price",
  {
    id: text().primaryKey(),
    variant_id: text().notNull().references(() => variants.id, { onDelete: "cascade" }),
    currency: text().notNull(),
    amount: integer().notNull(),
    /** Applies once the cart holds this many of the product, over all its variants. */
    min_quantity: integer().notNull().default(1),
    /** Null is the public price. */
    price_group_id: text().references(() => priceGroups.id, { onDelete: "cascade" }),
  },
  (t) => [
    unique("price_rule").on(t.variant_id, t.currency, t.min_quantity, t.price_group_id).nullsNotDistinct(),
    check("price_amount", sql`amount >= 0 AND min_quantity >= 1`),
  ]
)

// ---- Stock ----

export const locations = pgTable("stock_location", { id: text().primaryKey(), name: text().notNull().unique() })

export const stock = pgTable(
  "stock_level",
  {
    variant_id: text().notNull().references(() => variants.id, { onDelete: "cascade" }),
    location_id: text().notNull().references(() => locations.id),
    stocked: integer().notNull().default(0),
    reserved: integer().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.variant_id, t.location_id] }),
    // The last line of defence against overselling.
    check("stock_not_oversold", sql`reserved >= 0 AND reserved <= stocked`),
  ]
)

// ---- Sales channels ----

/** Where sales come from: the website, a shop counter (POS), or a marketplace such as Shopee. */
export const channels = pgTable("sales_channel", {
  id: text().primaryKey(),
  name: text().notNull().unique(),
  kind: text({ enum: ["online", "pos", "marketplace"] }).notNull(),
  /** When set, the channel sells only from this location, as a shop counter does. */
  location_id: text().references(() => locations.id),
})

// ---- Cart ----

export type Address = {
  name: string
  phone?: string
  line1: string
  line2?: string
  city: string
  region?: string
  postal_code: string
  country: string
}

/** Points at data kept by an add-on, such as a print design. */
export type Customization = { type: string; ref: string }

export const shippingOptions = pgTable("shipping_option", {
  id: text().primaryKey(),
  name: text().notNull(),
  description: text().notNull().default(""),
  currency: text().notNull(),
  amount: integer().notNull(),
  /** Shipping is free from this subtotal. */
  free_from: integer(),
  active: boolean().notNull().default(true),
})

/** Codes that shoppers type in at checkout. */
export const discounts = pgTable("discount", {
  id: text().primaryKey(),
  code: text().notNull().unique(),
  kind: text({ enum: ["percent", "amount", "free_shipping"] }).notNull(),
  /** 1000 is 10% for `percent`. For `amount` it is in the smallest unit of the currency. */
  value: integer().notNull(),
  currency: text().notNull(),
  min_subtotal: integer(),
  starts_at: time(),
  ends_at: time(),
  usage_limit: integer(),
  once_per_buyer: boolean().notNull().default(false),
  active: boolean().notNull().default(true),
  created_at: createdAt(),
})

export const carts = pgTable("cart", {
  id: text().primaryKey(),
  currency: text().notNull(),
  channel_id: text().notNull().references(() => channels.id),
  status: text({ enum: ["open", "completed"] }).notNull().default("open"),
  /** Set by staff only, because it unlocks company prices and terms. */
  company_id: text().references(() => companies.id),
  discount_id: text().references(() => discounts.id),
  created_at: createdAt(),
  updated_at: createdAt(),
})

export const cartLines = pgTable(
  "cart_line",
  {
    id: text().primaryKey(),
    cart_id: text().notNull().references(() => carts.id, { onDelete: "cascade" }),
    variant_id: text().notNull().references(() => variants.id, { onDelete: "cascade" }),
    quantity: integer().notNull(),
    customization: jsonb().$type<Customization>(),
    created_at: createdAt(),
  },
  (t) => [
    index("cart_line_cart").on(t.cart_id),
    check("cart_line_quantity", sql`quantity >= 1`),
  ]
)

// ---- Orders ----

export const orders = pgTable(
  "order",
  {
    id: text().primaryKey(),
    number: serial().notNull().unique(),
    /** Null for orders that never had a cart, such as ones from a marketplace. */
    cart_id: text().references(() => carts.id),
    channel_id: text().notNull().references(() => channels.id),
    /** The order's number on the marketplace it came from. */
    external_reference: text(),
    /** `returned` is a cash parcel that came back unpaid. */
    status: text({ enum: ["pending", "confirmed", "shipped", "canceled", "returned"] }).notNull().default("pending"),
    payment_status: text({ enum: ["unpaid", "on_terms", "on_delivery", "paid", "refunded"] }).notNull().default("unpaid"),
    /** Counter sales may have no email, address or delivery. */
    email: text(),
    company_id: text().references(() => companies.id),
    shipping_address: jsonb().$type<Address>(),
    shipping_name: text(),
    currency: text().notNull(),
    subtotal: integer().notNull(),
    discount_id: text().references(() => discounts.id),
    discount_code: text(),
    /** Taken off the subtotal. The total is subtotal, minus this, plus shipping. */
    discount: integer().notNull().default(0),
    shipping: integer().notNull(),
    total: integer().notNull(),
    tracking: text(),
    due_at: time(),
    created_at: createdAt(),
  },
  (t) => [
    // Pressing "Place order" twice cannot make two orders.
    uniqueIndex("order_once_per_cart").on(t.cart_id).where(sql`status <> 'canceled'`),
    // Importing the same marketplace order twice cannot make two orders.
    uniqueIndex("order_external").on(t.channel_id, t.external_reference),
    index("order_created").on(t.created_at),
    index("order_discount").on(t.discount_id),
  ]
)

/** A copy of what was bought, so later catalog changes do not rewrite old orders. */
export const orderLines = pgTable(
  "order_line",
  {
    id: text().primaryKey(),
    order_id: text().notNull().references(() => orders.id, { onDelete: "cascade" }),
    variant_id: text().references(() => variants.id, { onDelete: "set null" }),
    vendor_id: text().references(() => vendors.id),
    commission_bps: integer().notNull().default(0),
    title: text().notNull(),
    sku: text().notNull(),
    options: json().$type<Record<string, string>>().notNull(),
    quantity: integer().notNull(),
    unit_price: integer().notNull(),
    customization: jsonb().$type<Customization>(),
    customization_unit_price: integer().notNull().default(0),
    customization_summary: text(),
    total: integer().notNull(),
  },
  (t) => [index("order_line_order").on(t.order_id)]
)

export const reservations = pgTable(
  "reservation",
  {
    id: text().primaryKey(),
    order_line_id: text().notNull().references(() => orderLines.id, { onDelete: "cascade" }),
    variant_id: text().notNull(),
    location_id: text().notNull(),
    quantity: integer().notNull(),
  },
  (t) => [index("reservation_line").on(t.order_line_id)]
)

export const payments = pgTable(
  "payment",
  {
    id: text().primaryKey(),
    order_id: text().notNull().references(() => orders.id),
    provider: text().notNull(),
    /** The gateway's own id for this payment. */
    reference: text().notNull(),
    amount: integer().notNull(),
    status: text({ enum: ["pending", "paid", "on_terms", "on_delivery", "failed", "refunded"] }).notNull(),
    /** The gateway's page for this payment, so a shopper can go back to it. */
    url: text(),
    created_at: createdAt(),
  },
  (t) => [uniqueIndex("payment_reference").on(t.provider, t.reference), index("payment_order").on(t.order_id)]
)

// ---- Marketing pages ----

export const pages = pgTable("page", {
  id: text().primaryKey(),
  slug: text().notNull().unique(),
  /** What staff are working on. Its sections are checked against their types on every save. */
  draft: jsonb().$type<PageContent>().notNull(),
  /** What shoppers see. Null until the page is first published. */
  published: jsonb().$type<PageContent>(),
  /** Lets a storefront show the draft to staff, for a preview. */
  preview_token: text().notNull(),
  updated_at: createdAt(),
})

/** One row with the store-wide settings. */
export const site = pgTable("site", {
  id: text().primaryKey(),
  draft: jsonb().$type<Section>().notNull(),
  published: jsonb().$type<Section>(),
})

// ---- Staff ----

export const staff = pgTable("staff", {
  id: text().primaryKey(),
  email: text().notNull().unique(),
  password_hash: text().notNull(),
  role: text({ enum: ["owner", "manager", "production"] }).notNull(),
  created_at: createdAt(),
})

export const sessions = pgTable("staff_session", {
  /** SHA-256 of the cookie, so a leaked database does not leak logins. */
  token_hash: text().primaryKey(),
  staff_id: text().notNull().references(() => staff.id, { onDelete: "cascade" }),
  expires_at: time().notNull(),
})
