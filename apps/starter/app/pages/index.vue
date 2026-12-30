<script setup lang="ts">
const data = await useContentPage("home")
// Until a page named "home" is published, the front page lists the products.
const list = data.value?.page ? null : (await useFetch("/api/products", { key: "products" })).data
useSeoMeta({ description: () => data.value?.page?.description || undefined })
</script>

<template>
  <div>
    <PageSections v-if="data?.page" :sections="data.page.sections" :products="data.products" />
    <div v-else class="wrap py-12"><h1 class="mb-7 text-3xl font-bold">Products</h1><ProductGrid :products="list?.products ?? []" /></div>
  </div>
</template>
