<script setup lang="ts">
import type { SectionData } from "@mifanwy/starter-sections"
import Band from "./Band.vue"
import Words from "./Words.vue"

defineProps<{ section: SectionData<"hero"> }>()
const behind = { small: "min-h-72", medium: "min-h-[28rem]", tall: "min-h-[40rem]" }
const beside = { small: "md:h-72", medium: "md:h-[26rem]", tall: "md:h-[36rem]" }
</script>

<template>
  <div v-if="section.settings.image && section.settings.layout === 'behind'" class="relative flex items-end" :class="behind[section.settings.height]">
    <StorePicture :src="section.settings.image" alt="" class="absolute inset-0 size-full rounded-none!" />
    <div class="absolute inset-0 bg-black/50" />
    <div class="wrap relative py-12 text-white"><Words :blocks="section.blocks" large /></div>
  </div>
  <Band v-else :background="section.settings.background">
    <div :class="section.settings.image && 'grid items-center gap-8 md:grid-cols-2 md:gap-14'">
      <Words :blocks="section.blocks" large />
      <StorePicture v-if="section.settings.image" :src="section.settings.image" alt="" class="h-72 w-full" :class="beside[section.settings.height]" />
    </div>
  </Band>
</template>
