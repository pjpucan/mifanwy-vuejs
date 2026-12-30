<script setup lang="ts">
import { type Me, useApi } from "../lib.ts"
import { LoadingNote, PageFrame } from "../ui/index.ts"
import InvoiceSettingsForm from "./InvoiceSettingsForm.vue"

defineProps<{ me: Me }>()
const found = useApi("/invoice-settings")
</script>

<template>
  <PageFrame title="Invoice settings" :back="['invoices', 'invoices']">
    <LoadingNote :of="found" />
    <InvoiceSettingsForm v-if="found.data" :found="found.data" :may-edit="me.staff.permissions.includes('settings')" />
  </PageFrame>
</template>
