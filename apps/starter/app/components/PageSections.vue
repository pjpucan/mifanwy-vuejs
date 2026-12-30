<script setup lang="ts">
import type { ProductSummary, Section } from "@mifanwy/client"
import type { SectionName } from "@mifanwy/starter-sections"
import { parts } from "../sections/index.ts"

const props = defineProps<{ sections: Section[]; products: ProductSummary[] }>()
provideSectionProducts(() => props.products)
// The API only sends sections and settings that match the definitions.
const known = (section: Section) => section.type in parts
</script>

<template>
  <template v-for="s in sections" :key="s.id">
    <section v-if="known(s)" :data-section="s.id"><component :is="parts[s.type as SectionName]" :section="s" /></section>
  </template>
</template>
