/** One content page. `?preview=` with the page's secret token shows its draft. */
export async function useContentPage(slug: string) {
  const preview = [useRoute().query.preview].flat()[0] ?? undefined
  const { data, error } = await useFetch(`/api/pages/${encodeURIComponent(slug)}`, { key: `page ${slug} ${preview ?? ""}`, query: { preview } })
  orErrorPage(error.value)
  return data
}
