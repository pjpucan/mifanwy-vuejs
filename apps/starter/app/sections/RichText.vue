<script setup lang="ts">
import type { SectionData } from "@mifanwy/starter-sections"
import Band from "./Band.vue"
import Words from "./Words.vue"

defineProps<{ section: SectionData<"rich_text"> }>()
</script>

<template><Band :background="section.settings.background"><Words :blocks="section.blocks" :center="section.settings.align === 'center'" /></Band></template>
