<script setup lang="ts">
import type { SectionData } from "@mifanwy/starter-sections"
import Band from "./Band.vue"

const props = defineProps<{ section: SectionData<"products"> }>()
const products = useSectionProducts()
const shown = computed(() => {
  const { products: chosen, count } = props.section.settings
  return chosen.length ? chosen.flatMap((handle) => products.value.find((p) => p.handle === handle) ?? []) : products.value.slice(0, count ?? 4)
})
</script>

<template>
  <Band :background="section.settings.background" :heading="section.settings.heading">
    <ProductGrid v-if="shown.length" :products="shown" />
    <p v-else>No products are on sale yet.</p>
  </Band>
</template>
