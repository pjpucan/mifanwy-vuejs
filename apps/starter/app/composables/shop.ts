/** What the server knows. Components that ask for the same thing share one answer. */
export const useSite = () => useFetch("/api/site", { key: "site" })
export const useCart = () => useFetch("/api/cart", { key: "cart" })
/** Shows the error page when the thing does not exist or the store does not answer. */
export function orErrorPage(error: { statusCode?: number } | null | undefined) {
  if (error) throw createError({ statusCode: error.statusCode ?? 500, statusMessage: error.statusCode === 404 ? "Not found" : "The store did not answer", fatal: true })
}
