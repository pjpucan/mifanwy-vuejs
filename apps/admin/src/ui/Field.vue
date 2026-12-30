<script setup lang="ts">
/** A label for one input. Give the input the `id` from the slot. */
import { useId } from "vue"

defineProps<{ label: string; hint?: string }>()
const id = useId()
</script>

<template>
  <div>
    <label :for="id" class="mb-1 block text-sm font-medium">{{ label }}</label>
    <slot :id="id" />
    <p v-if="hint" class="mt-1 text-sm text-soft">{{ hint }}</p>
  </div>
</template>
