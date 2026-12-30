<script setup lang="ts">
/** The blocks of one section, with a way to add the kinds that still fit. */
import type { Block, BlockType, Section, SectionType } from "@mifanwy/commerce/sections"
import { computed } from "vue"
import AddMenu from "./AddMenu.vue"
import { newBlock } from "./document.ts"
import OutlineRow from "./OutlineRow.vue"
import SortableList from "./SortableList.vue"

const props = defineProps<{ section: Section; type: SectionType; selected: string | null }>()
const emit = defineEmits<{ select: [block: Block]; move: [from: number, to: number]; add: [block: Block] }>()
const fitting = computed(() => {
  const { section: { blocks }, type } = props
  const count = (t: BlockType) => blocks.filter((b) => b.type === t.type).length
  return blocks.length >= (type.max_blocks ?? 50) ? [] : (type.blocks ?? []).filter((t) => !t.max || count(t) < t.max)
})
</script>

<template>
  <div class="ml-4 border-l border-line pl-1.5">
    <SortableList v-slot="{ item, index }" :items="section.blocks" @move="(from, to) => emit('move', from, to)">
      <OutlineRow :part="item" :index="index" :active="selected === item.id" :type="type.blocks?.find((t) => t.type === item.type)" @select="emit('select', item)" />
    </SortableList>
    <AddMenu label="Add block" :types="fitting" @add="(t) => emit('add', newBlock(t))" />
  </div>
</template>
