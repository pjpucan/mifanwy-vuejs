<script setup lang="ts" generic="T extends { id: string }">
/** A list whose rows can be dragged by their handle, or moved with the keyboard. Each row is an `OutlineRow`. */
import { DragDropProvider } from "@dnd-kit/vue"
import { isSortable } from "@dnd-kit/vue/sortable"

defineProps<{ items: T[] }>()
const emit = defineEmits<{ move: [from: number, to: number] }>()
const end = (event: { canceled?: boolean; operation: { source: any } }) => {
  const { source } = event.operation
  if (!event.canceled && isSortable(source) && source.initialIndex !== source.index) emit("move", source.initialIndex, source.index)
}
</script>

<template>
  <DragDropProvider @drag-end="end">
    <ul><template v-for="(item, index) in items" :key="item.id"><slot :item="item" :index="index" /></template></ul>
  </DragDropProvider>
</template>
