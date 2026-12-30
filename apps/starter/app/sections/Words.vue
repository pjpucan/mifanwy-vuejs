<script setup lang="ts">
/** Heading, text and button blocks in the order the seller chose. */
import type { SectionData } from "@mifanwy/starter-sections"

type Blocks = SectionData<"hero">["blocks"]
defineProps<{ blocks: Blocks; large?: boolean; center?: boolean }>()
</script>

<template>
  <div class="flex flex-wrap gap-x-3 gap-y-4" :class="center && 'justify-center text-center'">
    <template v-for="b in blocks" :key="b.id">
      <component :is="large ? 'h1' : 'h2'" v-if="b.type === 'heading'" :data-block="b.id" class="w-full font-bold leading-tight" :class="large ? 'text-4xl md:text-5xl' : 'text-2xl md:text-3xl'">{{ b.settings.text }}</component>
      <p v-else-if="b.type === 'text'" :data-block="b.id" class="max-w-prose basis-full whitespace-pre-line leading-relaxed" :class="large && 'text-lg'">{{ b.settings.text }}</p>
      <NuxtLink v-else :data-block="b.id" :to="b.settings.link || '/'" class="btn" :class="b.settings.quiet && 'btn-quiet'">{{ b.settings.label }}</NuxtLink>
    </template>
  </div>
</template>
