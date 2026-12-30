<script setup lang="ts">
import type { PageProps } from "../lib.ts"
import OrderDetail from "./OrderDetail.vue"
import OrderList from "./OrderList.vue"

defineProps<PageProps>()
</script>

<template><OrderDetail v-if="id" :id="id" /><OrderList v-else /></template>
