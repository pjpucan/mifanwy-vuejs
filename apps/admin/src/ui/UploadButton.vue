<script setup lang="ts">
/** A button that opens the file picker and uploads what was chosen. */
import { ref } from "vue"
import { uploadImage } from "../lib.ts"
import Problem from "./Problem.vue"

defineProps<{ label: string }>()
const emit = defineEmits<{ done: [url: string] }>()
const busy = ref(false)
const error = ref<Error | null>(null)
const choose = async (e: Event) => {
  const box = e.target as HTMLInputElement
  const file = box.files?.[0]
  box.value = ""
  if (!file) return
  busy.value = true
  error.value = null
  try {
    emit("done", await uploadImage(file))
  } catch (problem) {
    error.value = problem as Error
  }
  busy.value = false
}
</script>

<template>
  <div class="space-y-2">
    <label class="btn-quiet has-focus-visible:outline-2 has-focus-visible:outline-brand">
      {{ busy ? "Uploading" : label }}
      <input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp,image/avif" :disabled="busy" @change="choose">
    </label>
    <Problem :error="error" />
  </div>
</template>
