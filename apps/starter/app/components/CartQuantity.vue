<script setup lang="ts">
const props = defineProps<{ lineId: string; title: string; quantity: number }>()
const { busy, error, run } = useAction()
const text = ref(String(props.quantity))
watch(() => props.quantity, (next) => { text.value = String(next) })
const save = (quantity: number) => run("PATCH", "/api/cart/lines", { line_id: props.lineId, quantity })
const changed = () => {
  if (busy.value) return
  if (!/^[1-9]\d{0,3}$/.test(text.value)) text.value = String(props.quantity)
  else if (Number(text.value) !== props.quantity) save(Number(text.value))
}
</script>

<template>
  <div class="text-center">
    <input v-model="text" :aria-label="`Quantity of ${title}`" inputmode="numeric" class="field w-16 text-center" :disabled="busy" @blur="changed" @keydown.enter="changed">
    <button type="button" class="mt-1 block w-full cursor-pointer py-1 text-sm underline" :disabled="busy" @click="save(0)">Remove<span class="sr-only"> {{ title }}</span></button>
    <p v-if="error" role="alert" class="text-sm">{{ error }}</p>
  </div>
</template>
