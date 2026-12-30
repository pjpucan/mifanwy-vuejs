import { StoreError } from "@mifanwy/client"
import type { EventHandlerRequest, H3Event } from "h3"

/** What every change answers with: a message to show, or where to go next. */
export type Result = { error: string | null; next?: string }

/** A route that changes something. Problems become a message for the shopper. */
export const defineAction = (work: (event: H3Event<EventHandlerRequest>, body: Record<string, unknown>) => Promise<{ next?: string } | void>) =>
  defineEventHandler(async (event): Promise<Result> => {
    // Only this store's own pages may change a cart or an order.
    const origin = getHeader(event, "origin")
    if (origin && URL.parse(origin)?.host !== getRequestHost(event, { xForwardedHost: true })) {
      throw createError({ statusCode: 403, statusMessage: "Not allowed from another site" })
    }
    const body: unknown = await readBody(event)
    try {
      return { error: null, ...(await work(event, body && typeof body === "object" ? (body as Record<string, unknown>) : {})) }
    } catch (error) {
      if (error instanceof StoreError) {
        setResponseStatus(event, error.status)
        return { error: error.message }
      }
      console.error(error)
      setResponseStatus(event, 502)
      return { error: "The store did not answer. Try again in a moment." }
    }
  })
