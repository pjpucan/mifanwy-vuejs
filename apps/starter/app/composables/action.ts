import type { Result } from "../../server/utils/action.ts"

/** Sends a change to this store's server, then shows the new state of the page. */
export function useAction() {
  const busy = ref(false)
  const error = ref<string | null>(null)
  /** True when it worked. */
  async function run(method: "POST" | "PATCH", path: string, body: Record<string, unknown> = {}) {
    busy.value = true
    let result: Result
    try {
      result = await $fetch<Result>(path, { method, body, ignoreResponseError: true })
    } catch {
      result = { error: "The store did not answer. Try again in a moment." }
    }
    error.value = result.error
    if (result.next?.startsWith("/")) {
      await navigateTo(result.next)
      await refreshNuxtData("cart")
    } else if (result.next) {
      // The payment page. The button stays off until the browser has left.
      await navigateTo(result.next, { external: true })
      return true
    } else {
      // Also after a problem, because prices or stock may have changed in the meantime.
      await refreshNuxtData()
    }
    busy.value = false
    return !result.error
  }
  return { busy, error, run }
}
