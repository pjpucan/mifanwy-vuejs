<script setup lang="ts">
/** The customizer in the admin shows this page and sends it the draft while the seller edits. */
import type { FromPreview, ToPreview } from "@mifanwy/commerce/sections"
import type { SiteData } from "@mifanwy/starter-sections"

definePageMeta({ layout: false })
useSeoMeta({ title: "Preview", robots: "noindex" })
type Command = FromPreview extends infer M ? (M extends { source: string } ? Omit<M, "source"> : never) : never

const { data } = await useFetch("/api/products", { key: "products" })
// Only the server knows these. The page brings them along.
const origins = useState("admin-origins", () => useRuntimeConfig().adminOrigins.split(",").map((o) => o.trim()))
const shown = shallowRef<ToPreview | null>(null)
const admin = ref<string | null>(null)
const spot = ref<{ top: number; index: number } | null>(null)

const sections = computed(() => shown.value?.page.sections ?? [])
const site = computed(() => (shown.value?.site as SiteData | null | undefined) ?? blankSite)
const sectionId = computed(() => shown.value?.selected?.split("/")[0])
const blockId = computed(() => shown.value?.selected?.split("/")[1])

const receive = (event: MessageEvent<ToPreview>) => {
  if (event.source !== window.parent || !origins.value.includes(event.origin) || event.data?.source !== "customizer") return
  admin.value = event.origin
  shown.value = event.data
}
const send = (command: Command) => admin.value && window.parent.postMessage({ source: "store-preview", ...command }, admin.value)

// Brings the selected part into view when the seller picks it in the list.
watch([sectionId, blockId], ([section, block]) => {
  if (!section) return
  const part = document.querySelector(block ? `[data-block="${CSS.escape(block)}"]` : `[data-section="${CSS.escape(section)}"]`)
  if (!part) return
  const { top, bottom } = part.getBoundingClientRect()
  if (top < 0 || top > innerHeight - 80 || (bottom > innerHeight && bottom - top < innerHeight)) part.scrollIntoView({ block: bottom - top < innerHeight ? "center" : "start" })
}, { flush: "post" })

// Keeps the small toolbar on the selected section while the page changes height.
const place = () => {
  const index = sections.value.findIndex((s) => s.id === sectionId.value)
  const part = index < 0 ? null : document.querySelector(`main [data-section="${CSS.escape(sections.value[index]!.id)}"]`)
  spot.value = part ? { index, top: part.getBoundingClientRect().top + scrollY } : null
}
watch(shown, place, { flush: "post" })

let watcher: ResizeObserver | undefined
onMounted(() => {
  addEventListener("message", receive)
  watcher = new ResizeObserver(place)
  watcher.observe(document.body)
  // The admin's address is not known yet. This message says nothing secret.
  window.parent.postMessage({ source: "store-preview", type: "ready" } satisfies FromPreview, "*")
})
onBeforeUnmount(() => { removeEventListener("message", receive); watcher?.disconnect() })

const click = (event: MouseEvent) => {
  const target = event.target as HTMLElement
  if (target.closest("[data-toolbar]")) return
  event.preventDefault()
  event.stopPropagation()
  const section = target.closest<HTMLElement>("[data-section]")?.dataset.section
  if (section) send({ type: "select", section, block: target.closest<HTMLElement>("[data-block]")?.dataset.block })
}
const outlines = computed(() => `
  [data-section], [data-block] { cursor: pointer; }
  [data-section]:hover { outline: 2px solid #2563eb80; outline-offset: -2px; }
  ${sectionId.value ? `[data-section="${CSS.escape(sectionId.value)}"] { outline: 2px solid #2563eb; outline-offset: -2px; }` : ""}
  ${blockId.value ? `[data-block="${CSS.escape(blockId.value)}"] { outline: 2px dashed #2563eb; outline-offset: 4px; }` : ""}
`)
const button = "cursor-pointer px-3 py-2 hover:bg-white/20 disabled:opacity-40"
</script>

<template>
  <p v-if="!shown" class="p-8 text-center">This page shows your changes inside the customizer.</p>
  <div v-else @click.capture="click" @submit.capture.prevent>
    <component :is="'style'">{{ outlines }}</component>
    <div v-if="spot && sectionId" data-toolbar class="absolute right-3 z-50 flex overflow-hidden rounded-md bg-[#2563eb] font-sans text-sm font-medium text-white shadow-lg" :style="{ top: `${spot.top + 10}px` }">
      <button type="button" :class="button" :disabled="spot.index === 0" @click="send({ type: 'move', section: sectionId, by: -1 })">Move up</button>
      <button type="button" :class="button" :disabled="spot.index === sections.length - 1" @click="send({ type: 'move', section: sectionId, by: 1 })">Move down</button>
      <button type="button" :class="button" @click="send({ type: 'remove', section: sectionId })">Remove</button>
    </div>
    <Shell :site="site" :cart-count="0">
      <PageSections v-if="sections.length" :sections="sections" :products="data?.products ?? []" />
      <p v-else class="wrap py-24 text-center text-soft">This page is empty. Add a section to start.</p>
    </Shell>
  </div>
</template>
