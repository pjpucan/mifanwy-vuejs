<script setup lang="ts">
import type { PageProps } from "../lib.ts"
import ProductDetail from "./ProductDetail.vue"
import ProductList from "./ProductList.vue"
import ProductNew from "./ProductNew.vue"

defineProps<PageProps>()
</script>

<template>
  <ProductNew v-if="id === 'new'" :me="me" />
  <ProductDetail v-else-if="id" :id="id" :me="me" />
  <ProductList v-else />
</template>
