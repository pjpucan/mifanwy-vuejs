import type { ProductSummary } from "@mifanwy/client"

/** A content page, with the products when one of its sections shows them. `?preview=` with the page's secret token gives the draft. */
export default defineEventHandler(async (event) => {
  const store = useStore()
  const preview = [getQuery(event).preview].flat()[0]
  const page = await store.pages.get(getRouterParam(event, "slug", { decode: true })!, preview ? String(preview) : undefined).catch(missing)
  const products: ProductSummary[] = page?.sections.some((s) => s.type === "products") ? await store.products.list() : []
  return { page, products }
})
