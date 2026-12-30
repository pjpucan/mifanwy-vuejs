<script setup lang="ts">
defineProps<{ value: string }>()
const good = "bg-emerald-50 text-emerald-900"
const info = "bg-sky-50 text-sky-900"
const wait = "bg-amber-100 text-amber-900"
const tones: Record<string, string> = {
  active: good, confirmed: good, paid: good, published: good, sent: good, picked: good,
  "not started": info, shipped: info, on_terms: info, on_delivery: info,
  waiting: wait, unsaved: wait, "unpublished changes": wait, pending: wait, unpaid: wait, open: wait,
  failed: "bg-red-50 text-red-800",
}
const words: Record<string, string> = { on_terms: "invoice open", on_delivery: "cash on delivery", returned: "came back", pending: "waiting for payment" }
</script>

<template><span class="inline-block self-center rounded px-2 py-0.5 text-sm font-medium" :class="tones[value] ?? 'bg-stone-100 text-stone-700'">{{ words[value] ?? value }}</span></template>
