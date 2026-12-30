<script setup lang="ts">
import type { SectionData } from "@mifanwy/starter-sections"
import Band from "./Band.vue"

defineProps<{ section: SectionData<"columns"> }>()
</script>

<template>
  <Band :background="section.settings.background" :heading="section.settings.heading">
    <div class="grid gap-8 sm:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
      <div v-for="b in section.blocks" :key="b.id" :data-block="b.id">
        <StorePicture v-if="b.settings.image" :src="b.settings.image" alt="" class="mb-4 aspect-4/3 w-full" />
        <h3 class="text-lg font-semibold">{{ b.settings.title }}</h3>
        <p class="mt-1.5 whitespace-pre-line leading-relaxed opacity-80">{{ b.settings.text }}</p>
      </div>
    </div>
  </Band>
</template>
