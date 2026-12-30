<script setup lang="ts">
import { computed, ref } from "vue"

defineProps<{ id: string; label: string }>()
const value = defineModel<string>({ required: true })
/** Holds a colour code that is only half typed. The store only gets complete ones. */
const typed = ref<string | null>(null)
const text = computed({
  get: () => typed.value ?? value.value,
  set: (next) => { typed.value = next; if (/^#[0-9a-fA-F]{6}$/.test(next)) value.value = next },
})
</script>

<template>
  <div class="flex gap-2">
    <input v-model="value" type="color" :aria-label="`Pick ${label.toLowerCase()}`" class="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-line bg-white p-1" @input="typed = null">
    <input :id="id" v-model="text" class="field" maxlength="7" @blur="typed = null">
  </div>
</template>
