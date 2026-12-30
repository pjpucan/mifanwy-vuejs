<script setup lang="ts">
import type { SectionData } from "@mifanwy/starter-sections"
import Band from "./Band.vue"

defineProps<{ section: SectionData<"faq"> }>()
</script>

<template>
  <Band :background="section.settings.background" :heading="section.settings.heading">
    <div class="max-w-3xl divide-y divide-current/20 border-y border-current/20">
      <details v-for="b in section.blocks" :key="b.id" :data-block="b.id" class="group py-4">
        <summary class="flex cursor-pointer list-none justify-between gap-4 font-semibold">{{ b.settings.question }}<span aria-hidden="true" class="group-open:rotate-45">+</span></summary>
        <p class="mt-2 whitespace-pre-line leading-relaxed opacity-80">{{ b.settings.answer }}</p>
      </details>
    </div>
  </Band>
</template>
