<script setup lang="ts">
import type { Block, BlockType, Section, SectionType } from "@mifanwy/commerce/sections"
import { useSortable } from "@dnd-kit/vue/sortable"
import { computed, useTemplateRef } from "vue"

const props = defineProps<{ part: Block | Section; index: number; type: BlockType | SectionType | undefined; active: boolean }>()
const emit = defineEmits<{ select: [] }>()
const element = useTemplateRef<HTMLElement>("row")
const handle = useTemplateRef<HTMLElement>("handle")
const { isDragging } = useSortable({ id: () => props.part.id, index: () => props.index, element, handle })

/** The first words a seller typed in this section or block, to tell similar rows apart. */
function firstWords(part: Block | Section, type: BlockType | SectionType | undefined): string {
  const field = Object.entries(type?.fields ?? {}).find(([key, f]) => (f.type === "text" || f.type === "long_text") && part.settings[key])
  if (field) return String(part.settings[field[0]])
  if (!("blocks" in part)) return ""
  const inside = type && "blocks" in type ? type.blocks : undefined
  return part.blocks.map((b) => firstWords(b, inside?.find((t) => t.type === b.type))).find(Boolean) ?? ""
}
const note = computed(() => firstWords(props.part, props.type))
const label = computed(() => props.type?.label ?? `${props.part.type} (removed)`)
</script>

<template>
  <li ref="row" :class="isDragging && 'relative z-10 rounded-md bg-white shadow-lg'">
    <div class="flex items-center rounded-md" :class="active ? 'bg-brand text-white' : 'hover:bg-wash'">
      <button ref="handle" type="button" :aria-label="`Move ${label}`" title="Drag to move" class="cursor-grab touch-none self-stretch px-2 opacity-60 hover:opacity-100">
        <svg aria-hidden="true" width="10" height="16" fill="currentColor"><template v-for="y in [2, 8, 14]" :key="y"><circle v-for="x in [2, 8]" :key="x" :cx="x" :cy="y" r="1.5" /></template></svg>
      </button>
      <button type="button" :aria-current="active" class="min-w-0 grow cursor-pointer py-2 pr-2 text-left" @click="emit('select')">
        <span class="block font-medium">{{ label }}</span>
        <span v-if="note" class="block truncate text-sm" :class="active ? 'text-white/80' : 'text-soft'">{{ note }}</span>
      </button>
    </div>
    <slot />
  </li>
</template>
