<script setup lang="ts">
defineProps<{ background: "plain" | "tint" | "accent"; heading?: string }>()
const bands = { plain: "", tint: "bg-tint", accent: "on-accent bg-accent text-on-accent" }
</script>

<template>
  <div class="py-12 md:py-16" :class="bands[background]">
    <div class="wrap">
      <h2 v-if="heading" class="mb-7 text-2xl font-bold md:text-3xl">{{ heading }}</h2>
      <slot />
    </div>
  </div>
</template>
