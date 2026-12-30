import { createHmac } from "node:crypto"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

/** Stands in for PayMongo's API, following its public documentation. It is not PayMongo's own code. */
export async function startFakePayMongo(secretKey: string, webhookSecret: string) {
  const sessions = new Map<string, any>()
  const byKey = new Map<string, any>()
  const refunds: any[] = []
  const requests: any[] = []
  const state = { down: false, refund: "succeeded" }

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const text = Buffer.concat(chunks).toString()
    const input = text ? JSON.parse(text).data.attributes : undefined
    const send = (status: number, body: object) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body))
    const fail = (status: number, detail: string) => send(status, { errors: [{ code: "parameter_invalid", detail }] })
    requests.push({ method: req.method, url: req.url, input })
    if (state.down) return fail(500, "down")
    if (req.headers.authorization !== `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`) return fail(401, "bad key")
    const key = req.headers["idempotency-key"] as string | undefined
    if (key && byKey.has(key)) return send(200, { data: byKey.get(key) })

    const [, , kind, id, action] = req.url!.split("/")
    if (kind === "refunds" && req.method === "POST") {
      const refund = { id: `ref_${refunds.length + 1}`, type: "refund", attributes: { ...input, status: state.refund } }
      refunds.push(refund)
      if (key) byKey.set(key, refund)
      return send(200, { data: refund })
    }
    if (kind !== "checkout_sessions") return fail(404, "no such address")
    if (!id) {
      const made = `cs_${sessions.size + 1}`
      const session = { id: made, type: "checkout_session", attributes: { ...input, status: "active", livemode: false, checkout_url: `http://paymongo.test/${made}`, payments: [] as any[] } }
      sessions.set(made, session)
      if (key) byKey.set(key, session)
      return send(200, { data: session })
    }
    const session = sessions.get(id)
    if (!session) return fail(404, "no such session")
    if (action === "expire") {
      if (session.attributes.status === "expired" || session.busy || session.attributes.payments.length) return fail(400, "cannot expire")
      session.attributes.status = "expired"
    }
    send(200, { data: session })
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    sessions, refunds, requests, state,
    pay(id: string) {
      const { attributes } = sessions.get(id)
      attributes.payments.push({ id: `pay_${id}`, type: "payment", attributes: { status: "paid", amount: attributes.line_items[0].amount, currency: "PHP" } })
    },
    /** The message PayMongo sends after a payment, and its signature header. */
    message(id: string, { livemode = false, part = "te", secret = webhookSecret, change = (_: any) => {} } = {}) {
      const session = structuredClone(sessions.get(id))
      change(session)
      const body = JSON.stringify({ data: { id: "evt_1", type: "event", attributes: { type: "checkout_session.payment.paid", livemode, data: session } } })
      const t = Math.floor(Date.now() / 1000)
      const signature = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")
      return { body, signature: part === "te" ? `t=${t},te=${signature},li=` : `t=${t},te=,li=${signature}` }
    },
    stop: () => new Promise((done) => server.close(done)),
  }
}
