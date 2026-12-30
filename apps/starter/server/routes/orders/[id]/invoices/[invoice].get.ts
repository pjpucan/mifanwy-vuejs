/** Passes the invoice page on, so shoppers never need the address of the API. */
export default defineEventHandler(async (event) => {
  const param = (name: string) => getRouterParam(event, name, { decode: true })!
  const page = await useStore().orders.invoicePage(param("id"), param("invoice")).catch(missing)
  if (page === null) {
    setResponseStatus(event, 404)
    return "This invoice was not found."
  }
  setResponseHeaders(event, {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    "cache-control": "private, no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex",
  })
  return page
})
