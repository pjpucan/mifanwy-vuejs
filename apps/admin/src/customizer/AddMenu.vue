<script setup lang="ts" generic="T extends { type: string; label: string }">
import { ref } from "vue"

defineProps<{ label: string; types: T[] }>()
const emit = defineEmits<{ add: [type: T] }>()
const open = ref(false)
const style = "cursor-pointer rounded-md px-3 py-2 text-left font-medium text-brand hover:bg-wash"
</script>

<template>
  <button v-if="types.length === 1" type="button" :class="style" @click="emit('add', types[0]!)">Add {{ types[0]!.label.toLowerCase() }}</button>
  <div v-else-if="types.length">
    <button type="button" :class="style" :aria-expanded="open" @click="open = !open">{{ open ? "Close" : label }}</button>
    <div v-if="open" class="mb-2 grid grid-cols-2 gap-1.5 px-1">
      <button v-for="t in types" :key="t.type" type="button" class="btn-quiet px-2 py-1.5" @click="emit('add', t); open = false">{{ t.label }}</button>
    </div>
  </div>
</template>
