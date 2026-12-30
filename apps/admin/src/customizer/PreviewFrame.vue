<script setup lang="ts">
/** The real store in a frame. It draws the draft that this component sends it. */
import type { FromPreview, ToPreview } from "@mifanwy/commerce/sections"
import { computed, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef, watch } from "vue"

const props = defineProps<{ storefront: string; content: Omit<ToPreview, "source">; phone: boolean }>()
const emit = defineEmits<{ command: [command: FromPreview] }>()
const DESKTOP = 1280
const PHONE = 390
const frame = useTemplateRef<HTMLIFrameElement>("frame")
const box = useTemplateRef<HTMLElement>("box")
const size = reactive({ width: 0, height: 0 })
const ready = ref(false)
const late = ref(false)

const send = () => frame.value?.contentWindow?.postMessage({ source: "customizer", ...props.content } satisfies ToPreview, props.storefront)
const receive = (event: MessageEvent<FromPreview>) => {
  if (event.origin !== props.storefront || event.source !== frame.value?.contentWindow || event.data?.source !== "store-preview") return
  if (event.data.type === "ready") {
    ready.value = true
    send()
  } else emit("command", event.data)
}
watch(() => props.content, () => { if (ready.value) send() })

let watcher: ResizeObserver | undefined
let timer: ReturnType<typeof setTimeout> | undefined
// Before the frame loads, so its first message is not missed.
addEventListener("message", receive)
onMounted(() => {
  timer = setTimeout(() => { late.value = true }, 6000)
  watcher = new ResizeObserver(([entry]) => { size.width = entry!.contentRect.width; size.height = entry!.contentRect.height })
  watcher.observe(box.value!)
})
onBeforeUnmount(() => { removeEventListener("message", receive); clearTimeout(timer); watcher?.disconnect() })

// The frame keeps a real screen width and is scaled down, so the store shows its true layout.
const style = computed(() => {
  const width = props.phone || size.width < 600 ? PHONE : Math.max(DESKTOP, size.width)
  const scale = Math.min(1, size.width / width)
  return { width: `${width}px`, height: `${size.height / scale || 0}px`, transform: `scale(${scale})`, left: `${Math.max(0, (size.width - width * scale) / 2)}px` }
})
</script>

<template>
  <div ref="box" class="relative min-h-0 grow overflow-hidden">
    <div v-if="late && !ready" role="alert" class="absolute inset-x-4 top-4 z-10 rounded-md bg-amber-100 px-4 py-3 text-amber-900">
      The store at {{ storefront }} is not answering, so there is no live preview. Your edits still work. Start the store, or check STOREFRONT_URL on the server and NUXT_ADMIN_ORIGINS in the store.
    </div>
    <iframe ref="frame" title="Store preview" :src="`${storefront}/preview`" sandbox="allow-scripts allow-same-origin" class="absolute top-0 origin-top-left border-0 bg-white shadow-sm" :style="style" />
  </div>
</template>
