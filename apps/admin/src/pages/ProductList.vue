<script setup lang="ts">
import { money, useApi } from "../lib.ts"
import { EmptyNote, LoadingNote, PageFrame, Status } from "../ui/index.ts"

const list = useApi("/products")
</script>

<template>
  <PageFrame title="Products">
    <template #actions><a class="btn" href="#/products/new">Add product</a></template>
    <LoadingNote :of="list" />
    <EmptyNote v-if="list.data?.products.length === 0">No products yet. Add your first one.</EmptyNote>
    <div v-else-if="list.data" class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Product</th><th>Brand</th><th>Status</th><th class="text-right">Price from</th></tr></thead>
        <tbody>
          <tr v-for="p in list.data.products" :key="p.id">
            <td><a class="font-medium link" :href="`#/products/${p.id}`">{{ p.title }}</a></td>
            <td class="text-soft">{{ p.brand }}</td><td><Status :value="p.status" /></td>
            <td class="text-right">{{ p.price_from === null ? "No price" : money(p.price_from, p.currency) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </PageFrame>
</template>
