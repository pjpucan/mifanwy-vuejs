/**
 * Takes GCash, Maya, QR Ph and cards through PayMongo's own checkout page, so card numbers
 * never reach your server. API: https://docs.paymongo.com/reference/checkout-session-resource
 */
import type { PaymentProvider, WebhookResult } from "@mifanwy/commerce"
import { CommerceError } from "@mifanwy/framework"
import { createHmac, timingSafeEqual } from "node:crypto"

const labels = {
  gcash: "GCash", paymaya: "Maya", qrph: "QR Ph", card: "card", grab_pay: "GrabPay", shopee_pay: "ShopeePay", billease: "BillEase",
}
export type PayMongoMethod = keyof typeof labels
export const payMongoMethods = Object.keys(labels) as PayMongoMethod[]

export type PayMongoOptions = {
  /** Starts with sk_test_ or sk_live_. */
  secretKey: string
  /**
   * Shown when you add the webhook in PayMongo. Without it, a payment is only noticed when the
   * shopper comes back to the store, or when the order would expire. Always set it when live.
   */
  webhookSecret?: string
  /** Each one must be switched on in your PayMongo account. */
  methods?: PayMongoMethod[]
  /** For tests. */
  apiUrl?: string
}

type Resource<T> = { id: string; attributes: T }
type Payment = Resource<{ status: string; amount: number; currency: string }>
type Session = Resource<{ checkout_url: string; status: string; payments?: Payment[]; metadata?: Record<string, string> | null }>
type Event = Resource<{ type: string; livemode: boolean; data: Session }>

class PayMongoError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(`PayMongo answered ${status}: ${message}`)
    this.status = status
  }
}

export function payMongo(options: PayMongoOptions): PaymentProvider {
  const { secretKey, webhookSecret, methods = ["gcash", "paymaya", "qrph", "card"], apiUrl = "https://api.paymongo.com" } = options
  if (!/^sk_(test|live)_/.test(secretKey)) throw new Error("The PayMongo secret key must start with sk_test_ or sk_live_")
  const live = secretKey.startsWith("sk_live_")
  if (live && !webhookSecret) throw new Error("Live PayMongo payments need the webhook secret")

  async function call<T>(method: "GET" | "POST", path: string, attributes?: object, idempotencyKey?: string): Promise<T> {
    const res = await fetch(`${apiUrl}/v1${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`,
        ...(attributes && { "content-type": "application/json" }),
        ...(idempotencyKey && { "idempotency-key": idempotencyKey }),
      },
      ...(attributes && { body: JSON.stringify({ data: { attributes } }) }),
      signal: AbortSignal.timeout(20_000),
    })
    const body = (await res.json().catch(() => null)) as { data?: T; errors?: { code?: string; detail?: string }[] } | null
    if (!res.ok || !body?.data) {
      throw new PayMongoError(res.status, body?.errors?.map((e) => e.detail ?? e.code).join(" ") || "no details")
    }
    return body.data
  }

  const session = (id: string) => call<Session>("GET", `/checkout_sessions/${encodeURIComponent(id)}`)
  /** PayMongo allows at most one paid payment in a session. */
  const paidIn = (s: Session) => s.attributes.payments?.find((p) => p.attributes.status === "paid")
  const resultOf = (s: Session): WebhookResult => {
    const payment = paidIn(s)
    return payment ? { reference: s.id, status: "paid", amount: payment.attributes.amount } : null
  }

  const names = methods.map((m) => labels[m])
  return {
    code: "paymongo",
    name: names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0]!,
    available: (cart) => cart.currency === "php",

    async start(request) {
      try {
        const { id, attributes } = await call<Session>("POST", "/checkout_sessions", {
          // One line with the total, so delivery and special prices always add up.
          line_items: [{ name: `Order ${request.order_number}`, amount: request.amount, currency: "PHP", quantity: 1 }],
          payment_method_types: methods,
          description: `Order ${request.order_number}`,
          reference_number: String(request.order_number),
          billing: { email: request.email },
          send_email_receipt: true,
          metadata: { sold_through: "store_checkout" },
          ...(request.return_url && { success_url: request.return_url, cancel_url: request.return_url }),
        }, request.idempotency_key)
        return { reference: id, status: "pending", redirect_url: attributes.checkout_url }
      } catch (error) {
        console.error("Could not open a PayMongo checkout:", error)
        throw new CommerceError("payment_unavailable", "The payment page could not be opened. Try again, or choose another way to pay.", 502)
      }
    },

    async cancel(reference) {
      try {
        await call("POST", `/checkout_sessions/${encodeURIComponent(reference)}/expire`)
      } catch (error) {
        // PayMongo gives the same answer for a session that is closed, paid or being paid.
        if (!(error instanceof PayMongoError) || error.status !== 400) throw error
        const now = await session(reference)
        if (now.attributes.status !== "expired" || paidIn(now)) throw error
      }
    },

    async check(reference) {
      return resultOf(await session(reference))
    },

    async refund(reference, amount) {
      const payment = paidIn(await session(reference))
      if (!payment) throw new CommerceError("not_refundable", "PayMongo has no paid payment for this order", 409)
      const refund = await call<Resource<{ status: string }>>(
        "POST", "/refunds", { amount, payment_id: payment.id, reason: "others", notes: "Order canceled" }, `refund_${reference}`
      )
      if (refund.attributes.status === "failed") {
        throw new CommerceError("refund_failed", "PayMongo could not make this refund. Make it in the PayMongo dashboard.", 502)
      }
    },

    async webhook(rawBody, headers) {
      if (!webhookSecret) throw new CommerceError("no_webhook_secret", "Set the PayMongo webhook secret first", 503)
      const parts = new Map(String(headers["paymongo-signature"] ?? "").split(",").map((p) => {
        const at = p.indexOf("=")
        return [p.slice(0, at).trim(), p.slice(at + 1).trim()] as const
      }))
      // `te` signs test events and `li` signs live ones. Only the kind that matches our key counts,
      // so a test payment can never pay for a real order. A message sent twice does no harm.
      const sent = Buffer.from(parts.get(live ? "li" : "te") ?? "", "hex")
      const expected = createHmac("sha256", webhookSecret).update(`${parts.get("t") ?? ""}.`).update(rawBody).digest()
      if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) {
        throw new CommerceError("bad_signature", "The PayMongo signature does not match", 401)
      }
      const event = (JSON.parse(rawBody.toString()) as { data: Event }).data.attributes
      if (event.type !== "checkout_session.payment.paid" || event.livemode !== live) return null
      // The same PayMongo account may also sell through payment links or another site.
      if (event.data.attributes.metadata?.sold_through !== "store_checkout") return null
      return resultOf(event.data)
    },
  }
}
