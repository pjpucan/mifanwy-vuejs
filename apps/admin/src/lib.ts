import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query"
import { computed, type MaybeRefOrGetter, onBeforeUnmount, reactive, ref, toValue } from "vue"

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/admin${path}`, {
    method,
    ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error?.message ?? "The server did not answer. Try again.")
  return data
}

/** Reads from the API. `data`, `error` and `isPending` are plain values. Do not destructure the result. */
export const useApi = <T = any,>(path: MaybeRefOrGetter<string>) =>
  useQuery({
    queryKey: computed(() => [toValue(path)]),
    queryFn: ({ queryKey }) => api<T>("GET", queryKey[0]!),
    shallow: true,
  }).state

type Change = { method?: string; path: string; body?: unknown }
/** Sends a change, then refreshes everything on screen. */
export function useSend() {
  const client = useQueryClient()
  const { mutate, reset, error, isPending, isSuccess } = useMutation({
    mutationFn: ({ method = "POST", path, body }: Change) => api(method, path, body),
    onSuccess: () => client.invalidateQueries(),
  })
  return reactive({ mutate, reset, error, isPending, isSuccess })
}

/** The parts of an address such as #/orders/123. */
export function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, "") || "orders"
  const route = ref(read())
  const change = () => { route.value = read(); scrollTo(0, 0) }
  addEventListener("hashchange", change)
  onBeforeUnmount(() => removeEventListener("hashchange", change))
  return computed(() => route.value.split("/"))
}
export const go = (path: string) => { location.hash = `/${path}` }

const digits = (currency: string) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2
export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency }).format((amount || 0) / 10 ** digits(currency))
/** "21.95" to 2195, or null if it is not an amount. */
export function parseMoney(text: string, currency: string) {
  const places = digits(currency)
  const ok = new RegExp(`^\\d{1,9}${places ? `(\\.\\d{1,${places}})?` : ""}$`).test(text.trim())
  return ok ? Math.round(Number(text) * 10 ** places) : null
}
export const toInput = (amount: number, currency: string) => (amount / 10 ** digits(currency)).toFixed(digits(currency))
/** "Black, L" */
export const optionText = (options: Record<string, string>) => Object.values(options).join(", ")

export type Me = {
  staff: { email: string; role: string; permissions: string[] }
  currency: string
  /** Where the store runs. Null when the server has no STOREFRONT_URL. */
  storefront_url: string | null
}
/** What every admin page receives. `id` is the second part of the address, as in #/orders/123. */
export type PageProps = { id?: string; me: Me }

/** Sends the picture and returns its address. */
export async function uploadImage(file: File): Promise<string> {
  const res = await fetch("/admin/images", { method: "POST", headers: { "content-type": file.type }, body: file })
  const data = await res.json().catch(() => null)
  if (res.status === 413) throw new Error("This picture is too large. The limit is 15 MB.")
  if (res.status === 415) throw new Error("Use a JPG, PNG, WebP or AVIF picture.")
  if (!res.ok) throw new Error(data?.error?.message ?? "The picture did not upload. Try again.")
  return data.url
}

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export const pageStatus = (p: any) => (!p?.published ? "draft" : same(p.published, p.draft) ? "published" : "unpublished changes")
