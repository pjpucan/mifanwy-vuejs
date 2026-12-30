<script setup lang="ts">
import type { ProductSummary } from "@mifanwy/client"

defineProps<{ products: ProductSummary[] }>()
</script>

<template>
  <ul class="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-4 md:gap-x-6">
    <li v-for="p in products" :key="p.id">
      <NuxtLink :to="`/products/${p.handle}`" class="group block">
        <StorePicture :src="p.images[0]" alt="" class="aspect-square w-full" />
        <h3 class="mt-3 font-medium group-hover:underline">{{ p.title }}</h3>
        <p v-if="p.price_from !== null" class="opacity-75">{{ money(p.price_from, p.currency) }}</p>
      </NuxtLink>
    </li>
  </ul>
</template>
