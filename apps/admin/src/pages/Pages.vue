<script setup lang="ts">
import Customizer from "../customizer/Customizer.vue"
import type { PageProps } from "../lib.ts"
import PageList from "./PageList.vue"

defineProps<PageProps>()
</script>

<template><Customizer v-if="id" :slug="id" :me="me" /><PageList v-else /></template>
