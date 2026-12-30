<script setup lang="ts">
import type { PageProps } from "../lib.ts"
import InvoiceList from "./InvoiceList.vue"
import InvoiceSettings from "./InvoiceSettings.vue"

defineProps<PageProps>()
</script>

<template><InvoiceSettings v-if="id === 'settings'" :me="me" /><InvoiceList v-else /></template>
