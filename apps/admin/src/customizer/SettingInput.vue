<script setup lang="ts">
import type { Field as FieldType } from "@mifanwy/commerce/sections"
import { computed } from "vue"
import { Field, UploadButton } from "../ui/index.ts"
import ColorInput from "./ColorInput.vue"
import ProductPicker from "./ProductPicker.vue"

const props = defineProps<{ field: FieldType }>()
const value = defineModel<any>({ required: true })
const number = computed({ get: () => value.value ?? "", set: (next) => { value.value = next === "" ? null : Number(next) } })
const badLink = computed(() => props.field.type === "link" && value.value !== "" && !/^(\/(?![/\\])|https?:\/\/)/.test(value.value))
const hint = computed(() => {
  if (badLink.value) return "Start with / for a page of this store, or https:// for another site"
  return props.field.hint ?? (props.field.type === "link" ? "For example /products or https://example.com" : undefined)
})
</script>

<template>
  <label v-if="field.type === 'toggle'" class="flex items-center gap-2"><input v-model="value" type="checkbox" class="size-4 accent-brand"> {{ field.label }}</label>
  <fieldset v-else-if="field.type === 'image'" class="space-y-2">
    <legend class="mb-1 text-sm font-medium">{{ field.label }}</legend>
    <img v-if="value" :src="value" alt="" class="max-h-40 w-full rounded-md border border-line bg-wash object-contain">
    <div class="flex flex-wrap items-start gap-2">
      <UploadButton :label="value ? 'Replace picture' : 'Upload picture'" @done="(url) => { value = url }" />
      <button v-if="value" type="button" class="btn-quiet" @click="value = ''">Remove</button>
    </div>
    <p v-if="field.hint" class="text-sm text-soft">{{ field.hint }}</p>
  </fieldset>
  <ProductPicker v-else-if="field.type === 'products'" v-model="value" :label="field.label" :hint="hint" :max="field.max ?? 24" />
  <Field v-else v-slot="{ id }" :label="field.label" :hint="hint">
    <textarea v-if="field.type === 'long_text'" :id="id" v-model="value" class="field" rows="5" :maxlength="field.max" />
    <select v-else-if="field.type === 'choice'" :id="id" v-model="value" class="field">
      <option v-for="c in field.choices" :key="c.value" :value="c.value">{{ c.label }}</option>
    </select>
    <input v-else-if="field.type === 'number'" :id="id" v-model="number" type="number" step="any" class="field" :min="field.min" :max="field.max">
    <ColorInput v-else-if="field.type === 'color'" :id="id" v-model="value" :label="field.label" />
    <input v-else-if="field.type === 'link'" :id="id" v-model="value" class="field" :aria-invalid="badLink">
    <input v-else :id="id" v-model="value" class="field" :maxlength="(field.type === 'text' && field.max) || 300">
  </Field>
</template>
