<script setup lang="ts">
const handle = String(useRoute("products-handle").params.handle)
const { data, error } = await useFetch(`/api/products/${encodeURIComponent(handle)}`, { key: `product ${handle}` })
orErrorPage(error.value)
const product = computed(() => data.value?.product)
useSeoMeta({ title: () => product.value?.title, description: () => product.value?.description.slice(0, 160) })
</script>

<template>
  <div v-if="product" class="wrap grid gap-8 py-8 md:grid-cols-2 md:gap-14 md:py-12">
    <div class="space-y-4">
      <StorePicture :src="product.images[0]" :alt="product.title" class="aspect-square w-full" />
      <div v-if="product.images.length > 1" class="grid grid-cols-3 gap-4">
        <StorePicture v-for="(src, i) in product.images.slice(1)" :key="src" :src="src" :alt="`${product.title}, picture ${i + 2}`" class="aspect-square w-full" />
      </div>
    </div>
    <div class="space-y-6">
      <div>
        <h1 class="text-3xl font-bold">{{ product.title }}</h1>
        <p v-if="product.vendor || product.brand" class="mt-1 text-soft">{{ product.vendor ? `Sold by ${product.vendor.name}` : product.brand }}</p>
      </div>
      <BuyBox :product="product" />
      <p v-if="product.description" class="max-w-prose whitespace-pre-line leading-relaxed">{{ product.description }}</p>
    </div>
  </div>
</template>
