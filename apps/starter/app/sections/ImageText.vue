<script setup lang="ts">
import type { SectionData } from "@mifanwy/starter-sections"
import Band from "./Band.vue"
import Words from "./Words.vue"

defineProps<{ section: SectionData<"image_text"> }>()
</script>

<template>
  <Band :background="section.settings.background">
    <div class="grid items-center gap-8 md:grid-cols-2 md:gap-14">
      <StorePicture :src="section.settings.image" :alt="section.settings.alt" class="aspect-4/3 w-full" :class="section.settings.side === 'right' && 'md:order-last'" />
      <Words :blocks="section.blocks" />
    </div>
  </Band>
</template>
