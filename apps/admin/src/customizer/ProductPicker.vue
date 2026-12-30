<script setup lang="ts">
import { useQuery } from "@tanstack/vue-query"
import { computed } from "vue"
import { Field } from "../ui/index.ts"

defineProps<{ label: string; hint?: string; max: number }>()
const value = defineModel<string[]>({ required: true })
type Product = { id: string; handle: string; title: string }
// The public list, so people who only edit pages can use it too.
const { data } = useQuery({ queryKey: ["store products"], queryFn: async (): Promise<{ products?: Product[] }> => (await fetch("/store/products")).json() })
const products = computed(() => data.value?.products ?? [])
const add = (e: Event) => {
  const box = e.target as HTMLSelectElement
  if (box.value) value.value = [...value.value, box.value]
  box.value = ""
}
</script>

<template>
  <div class="space-y-2">
    <Field v-slot="{ id }" :label="label" :hint="hint">
      <select :id="id" class="field" :disabled="value.length >= max" @change="add">
        <option value="">Add a product</option>
        <option v-for="p in products.filter((x) => !value.includes(x.handle))" :key="p.id" :value="p.handle">{{ p.title }}</option>
      </select>
    </Field>
    <div v-for="handle in value" :key="handle" class="flex items-center justify-between gap-2 rounded-md bg-wash px-3 py-1.5">
      {{ products.find((p) => p.handle === handle)?.title ?? `${handle} (not on sale)` }}
      <button type="button" class="btn-quiet py-1" @click="value = value.filter((h) => h !== handle)">Remove</button>
    </div>
  </div>
</template>
