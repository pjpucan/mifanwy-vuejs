import { CommerceError } from "@mifanwy/framework"

export type PaymentRequest = {
  /** Stays the same if a request is repeated. Pass it to the gateway to avoid double charges. */
  idempotency_key: string
  order_id: string
  order_number: number
  amount: number
  currency: string
  email: string
  phone?: string
  /** Null for a normal shopper. */
  payment_terms_days: number | null
  /** Where a gateway's own page should send the shopper afterwards. */
  return_url?: string
}

export type PaymentResult = {
  reference: string
  /**
   * `pending` means the shopper still has to pay, usually at `redirect_url`. With `on_terms`
   * and `on_delivery` the order goes ahead now and the money comes later.
   */
  status: "paid" | "pending" | "on_terms" | "on_delivery"
  redirect_url?: string
}

export type WebhookResult = { reference: string; status: "paid" | "failed"; amount?: number } | null

/** `subtotal` is what the items cost after any discount. */
export type PayingCart = { currency: string; subtotal: number; payment_terms_days: number | null }

/** Connects one payment method. GCash, PayMongo, Stripe and others each become one of these. */
export interface PaymentProvider {
  code: string
  name: string
  /** Leave out to offer the method on every cart. */
  available?(cart: PayingCart): boolean
  start(request: PaymentRequest): Promise<PaymentResult>
  /**
   * Undoes `start` when a later checkout step fails or an unpaid order ends. Must work again for
   * a payment that is already canceled, and must throw if the shopper paid or is paying now.
   */
  cancel(reference: string): Promise<void>
  /** May be called again for the same reference. Send the reference as the gateway's idempotency key. */
  refund(reference: string, amount: number): Promise<void>
  /** Asks the gateway how a payment stands. Covers a message that was lost or is late. */
  check?(reference: string): Promise<WebhookResult>
  /** Must check the gateway's signature against `rawBody`. Return null for events to ignore. */
  webhook?(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): Promise<WebhookResult>
}

export class PaymentProviders {
  readonly #all = new Map<string, PaymentProvider>()

  register(provider: PaymentProvider) {
    this.#all.set(provider.code, provider)
  }

  availableFor(cart: PayingCart) {
    return [...this.#all.values()].filter((p) => p.available?.(cart) ?? true)
  }

  get(code: string) {
    const provider = this.#all.get(code)
    if (!provider) throw new CommerceError("unknown_payment_method", "That payment method is not available")
    return provider
  }
}

/** Marks every order paid without taking money. For development only. */
export const testPayments: PaymentProvider = {
  code: "test",
  name: "Test payment (no money is taken)",
  start: async (r) => ({ reference: `test_${r.idempotency_key}`, status: "paid" }),
  cancel: async () => {},
  refund: async () => {},
}

/** Used by itself when a discount brings the total to zero. Shoppers never pick it. */
export const nothingToPay: PaymentProvider = {
  code: "free",
  name: "Nothing to pay",
  available: () => false,
  start: async (r) => ({ reference: `free_${r.idempotency_key}`, status: "paid" }),
  cancel: async () => {},
  refund: async () => {},
}

/** The courier collects the cash. The order is confirmed at once, so it can be packed. */
export function cashOnDelivery(options: { max_subtotal?: number } = {}): PaymentProvider {
  return {
    code: "cod",
    name: "Cash on delivery",
    available: (cart) => cart.subtotal <= (options.max_subtotal ?? Infinity),
    start: async (r) => {
      if (!r.phone) throw new CommerceError("phone_needed", "Add a phone number, so the courier can reach you")
      return { reference: `cod_${r.idempotency_key}`, status: "on_delivery" }
    },
    cancel: async () => {},
    refund: async () => {
      throw new CommerceError("refund_by_hand", "This order was paid in cash. Return the money to the buyer yourself.", 409)
    },
  }
}

/** Lets approved companies order now and pay by invoice. */
export const invoiceTerms: PaymentProvider = {
  code: "invoice",
  name: "Pay by invoice",
  available: (cart) => cart.payment_terms_days !== null,
  start: async (r) => {
    if (r.payment_terms_days === null) throw new CommerceError("no_terms", "This cart cannot pay by invoice", 403)
    return { reference: `invoice_${r.idempotency_key}`, status: "on_terms" }
  },
  cancel: async () => {},
  refund: async () => {},
}
