<script setup lang="ts">
const { data, error } = await useFetch("/api/products", { key: "products" })
orErrorPage(error.value)
useHead({ title: "Products" })
</script>

<template>
  <div class="wrap py-12">
    <h1 class="mb-7 text-3xl font-bold">Products</h1>
    <ProductGrid v-if="data?.products.length" :products="data.products" />
    <p v-else>No products are on sale yet.</p>
  </div>
</template>
