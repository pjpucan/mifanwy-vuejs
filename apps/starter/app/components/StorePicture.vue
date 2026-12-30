<script setup lang="ts">
import { imageUrl } from "@mifanwy/client"

defineProps<{ src: string | null | undefined; alt: string }>()
const { apiUrl } = useRuntimeConfig().public
</script>

<template>
  <img v-if="src" :src="imageUrl(apiUrl, src)" :alt="alt" loading="lazy" class="rounded-theme bg-tint object-cover">
  <div v-else aria-hidden="true" class="rounded-theme bg-tint" />
</template>
