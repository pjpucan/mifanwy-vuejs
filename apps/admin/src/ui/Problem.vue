<script setup lang="ts">
defineProps<{ error: Error | null | undefined }>()
</script>

<template><p v-if="error" role="alert" class="rounded-md bg-red-50 px-3 py-2 text-red-800">{{ error.message }}</p></template>
