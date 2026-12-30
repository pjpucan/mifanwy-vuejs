import { createStoreClient, StoreError } from "@mifanwy/client"
import type { H3Event } from "h3"

/** Nothing is cached between visits, so a change shows as soon as a seller publishes it. */
export function useStore() {
  const { apiUrl, storefrontKey } = useRuntimeConfig()
  return createStoreClient(apiUrl, { headers: storefrontKey ? { "x-storefront-key": storefrontKey } : {} })
}

/** For `.catch()`. Turns "not found" into null. */
export const missing = (error: unknown) => {
  if (error instanceof StoreError && error.status === 404) return null
  throw error
}
export const orNotFound = <T>(found: T | null): T => {
  if (found === null) throw createError({ statusCode: 404, statusMessage: "Not found" })
  return found
}

const CART = "cart"
const LAST_ORDER = "last_order"
/** The shopper's open cart, or null. An ordered cart counts as gone. */
export async function getCart(event: H3Event) {
  const id = getCookie(event, CART)
  const cart = id ? await useStore().cart.get(id).catch(missing) : null
  return cart?.status === "open" ? cart : null
}

const remember = (event: H3Event, name: string, id: string) =>
  setCookie(event, name, id, {
    httpOnly: true, sameSite: "lax", secure: useRuntimeConfig().siteUrl.startsWith("https:"), path: "/", maxAge: 60 * 60 * 24 * 60,
  })
export const rememberCart = (event: H3Event, id: string) => remember(event, CART, id)
export const rememberOrder = (event: H3Event, id: string) => remember(event, LAST_ORDER, id)
export const lastOrder = (event: H3Event) => getCookie(event, LAST_ORDER)
