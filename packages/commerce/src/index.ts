import type { CommerceModule } from "@mifanwy/framework"
import { fileURLToPath } from "node:url"
import { Auth } from "./auth.ts"
import { Carts } from "./cart.ts"
import { Catalog } from "./catalog.ts"
import { Content } from "./content.ts"
import { Discounts } from "./discounts.ts"
import { diskStorage, Images, type ImageStorage } from "./images.ts"
import { Inventory } from "./inventory.ts"
import { Orders } from "./orders.ts"
import { Partners } from "./partners.ts"
import { invoiceTerms, nothingToPay, type PaymentProvider, PaymentProviders } from "./payments.ts"
import { Pricing } from "./pricing.ts"
import { adminRoutes, storeRoutes } from "./routes.ts"

declare module "@mifanwy/framework" {
  interface Services {
    auth: Auth
    catalog: Catalog
    inventory: Inventory
    pricing: Pricing
    carts: Carts
    discounts: Discounts
    orders: Orders
    payments: PaymentProviders
    content: Content
    images: Images
    partners: Partners
  }
}

export type CommerceOptions = {
  /** Three-letter code. Amounts are in its smallest unit. */
  currency: string
  payments: PaymentProvider[]
  /** False only when the admin is served without HTTPS, as on your own computer. */
  secureCookies: boolean
  images: ImageStorage
  /** Address of the store that the customizer shows. Null hides the live preview. */
  storefrontUrl: string | null
}

export function commerce(options: CommerceOptions): CommerceModule {
  return {
    name: "commerce",
    migrations: fileURLToPath(new URL("../migrations", import.meta.url)),
    setup(kernel) {
      kernel.provide("auth", new Auth(kernel))
      kernel.provide("catalog", new Catalog(kernel))
      kernel.provide("inventory", new Inventory())
      kernel.provide("pricing", new Pricing())
      kernel.provide("discounts", new Discounts(kernel))
      kernel.provide("carts", new Carts(kernel))
      kernel.provide("content", new Content(kernel))
      kernel.provide("images", new Images(options.images))
      kernel.provide("partners", new Partners(kernel))
      kernel.provide("payments", new PaymentProviders())
      kernel.provide("orders", new Orders(kernel))
      for (const provider of [invoiceTerms, nothingToPay, ...options.payments]) kernel.services.payments.register(provider)
    },
    routes(app, kernel) {
      storeRoutes(app, kernel, options)
      adminRoutes(app, kernel, options)
    },
  }
}

export * as schema from "./schema.ts"
export { diskStorage }
export type { ImageStorage }
export type * from "./sections.ts"
export { cashOnDelivery, invoiceTerms, testPayments } from "./payments.ts"
export type { PayingCart, PaymentProvider, PaymentRequest, PaymentResult, WebhookResult } from "./payments.ts"
export type { Customizer, CustomizationPrice } from "./pricing.ts"
export type { Permission, Role } from "./auth.ts"
