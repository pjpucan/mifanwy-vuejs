<script setup lang="ts">
/** Draws the form for any section or block from the fields its developer defined. */
import type { Fields } from "@mifanwy/commerce/sections"
import SettingInput from "./SettingInput.vue"

defineProps<{ fields: Fields; values: Record<string, unknown> }>()
const emit = defineEmits<{ change: [key: string, value: unknown] }>()
</script>

<template><SettingInput v-for="(field, key) in fields" :key="key" :field="field" :model-value="values[key]" @update:model-value="(next) => emit('change', String(key), next)" /></template>
