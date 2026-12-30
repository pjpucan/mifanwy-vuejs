<script setup lang="ts">
import Problem from "./Problem.vue"

defineProps<{ of: { readonly isPending: boolean; readonly error: Error | null } }>()
</script>

<template>
  <Problem v-if="of.error" :error="of.error" />
  <p v-else-if="of.isPending" class="text-soft">Loading</p>
</template>
