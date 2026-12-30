import { commerce, type ImageStorage, type PaymentProvider } from "@mifanwy/commerce"
import { CommerceError, type CommerceModule, type Connection, Kernel } from "@mifanwy/framework"
import cookie from "@fastify/cookie"
import cors from "@fastify/cors"
import rateLimit from "@fastify/rate-limit"
import swagger from "@fastify/swagger"
import docs from "@scalar/fastify-api-reference"
import Fastify from "fastify"
import {
  hasZodFastifySchemaValidationErrors, jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider,
} from "fastify-type-provider-zod"
import { createHash, timingSafeEqual } from "node:crypto"

export type AppOptions = {
  currency: string
  payments: PaymentProvider[]
  /** Websites whose pages may call the store API from a browser. */
  storefrontOrigins: string[]
  secureCookies: boolean
  images: ImageStorage
  storefrontUrl: string | null
  /** Requests that carry this in `x-storefront-key` skip the rate limit. For your storefront's server. */
  storefrontKey?: string
  /** Add-ons, loaded after the commerce module. */
  modules: CommerceModule[]
  trustProxy?: boolean
  logger?: boolean
}

export async function createApp(db: Connection["db"], options: AppOptions) {
  const kernel = new Kernel(db, [
    commerce(options),
    ...options.modules,
  ])
  await kernel.setup()

  const app = Fastify({ logger: options.logger ?? false, trustProxy: options.trustProxy ?? false }).withTypeProvider<ZodTypeProvider>()
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)

  app.setErrorHandler((error: Error & { statusCode?: number; cause?: unknown }, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      const fields = error.validation.map((v) => ({ field: v.instancePath.slice(1).replaceAll("/", "."), message: v.message }))
      const first = fields[0]
      const message = first?.field ? `${first.field}: ${first.message}` : "Check the details and try again"
      return reply.status(400).send({ error: { code: "invalid_input", message, fields } })
    }
    if (error instanceof CommerceError) {
      return reply.status(error.status).send({ error: { code: error.code, message: error.message } })
    }
    if ((error.cause as { code?: string } | undefined)?.code === "23505") {
      return reply.status(409).send({ error: { code: "already_exists", message: "That name or code is already used" } })
    }
    if (error.statusCode && error.statusCode < 500) {
      return reply.status(error.statusCode).send({ error: { code: "bad_request", message: error.message } })
    }
    console.error(`${request.method} ${request.url} failed:`, error)
    return reply.status(500).send({ error: { code: "server_error", message: "Something went wrong on our side" } })
  })

  await app.register(cookie)
  await app.register(cors, { origin: options.storefrontOrigins, credentials: false, methods: ["GET", "POST", "PATCH"] })
  await app.register(rateLimit, {
    max: 600,
    timeWindow: "1 minute",
    // A storefront's server calls for all its shoppers from one address, so it needs no limit.
    allowList: (request) => {
      const sent = request.headers["x-storefront-key"]
      if (!options.storefrontKey || typeof sent !== "string") return false
      const [a, b] = [sent, options.storefrontKey].map((key) => createHash("sha256").update(key).digest())
      return timingSafeEqual(a!, b!)
    },
  })
  await app.register(swagger, {
    openapi: { info: { title: "Mifanwy API", version: "0.1.0" } },
    transform: jsonSchemaTransform,
  })
  await app.register(docs, { routePrefix: "/docs" })
  app.get("/openapi.json", { schema: { hide: true } as object }, () => app.swagger())
  app.get("/health", { schema: { hide: true } as object }, async () => {
    await db.execute("select 1")
    return { ok: true }
  })
  await app.register(async (scope) => {
    for (const module of kernel.modules) await module.routes?.(scope.withTypeProvider<ZodTypeProvider>(), kernel)
  })
  return { app, kernel }
}
