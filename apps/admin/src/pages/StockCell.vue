<script setup lang="ts">
import { computed, ref } from "vue"
import { useSend } from "../lib.ts"

const props = defineProps<{ variant: { id: string; sku: string; stocked: number } }>()
const send = useSend()
const text = ref(String(props.variant.stocked))
const changed = computed(() => /^\d+$/.test(text.value) && Number(text.value) !== props.variant.stocked)
const save = () => { if (changed.value) send.mutate({ method: "PUT", path: `/variants/${props.variant.id}/stock`, body: { stocked: Number(text.value) } }) }
</script>

<template>
  <form class="flex items-center justify-end gap-2" @submit.prevent="save">
    <span v-if="send.error" role="alert" class="text-sm text-red-800">{{ send.error.message }}</span>
    <button v-if="changed" class="btn-quiet py-1" :disabled="send.isPending">Save</button>
    <input v-model="text" :aria-label="`Stock of ${variant.sku}`" inputmode="numeric" class="field w-20 py-1 text-right">
  </form>
</template>
