<script setup lang="ts">
import type { Product } from "@mifanwy/client"

const props = defineProps<{ product: Product }>()
const { busy, error, run } = useAction()
const first = props.product.variants.find((v) => v.available > 0) ?? props.product.variants[0]
const chosen = ref<Record<string, string>>({ ...first?.options })
const quantity = ref(1)
const added = ref(false)

const variant = computed(() => props.product.variants.find((v) => props.product.options.every((o) => v.options[o.name] === chosen.value[o.name])))
const prices = computed(() => variant.value?.prices ?? [])
const price = computed(() => prices.value.findLast((p) => p.min_quantity <= quantity.value))
const left = computed(() => variant.value?.available ?? 0)

const choose = (name: string, value: string) => {
  chosen.value = { ...chosen.value, [name]: value }
  added.value = false
  error.value = null
}
const count = (e: Event) => {
  const box = e.target as HTMLInputElement
  quantity.value = Math.max(0, Math.floor(Number(box.value)))
}
const add = async () => {
  added.value = false
  if (variant.value) added.value = await run("POST", "/api/cart/lines", { variant_id: variant.value.id, quantity: quantity.value })
}
</script>

<template>
  <form class="space-y-6" @submit.prevent="add">
    <div>
      <p v-if="price" class="text-2xl font-semibold">{{ money(price.amount, product.currency) }}</p>
      <p v-for="p in prices.filter((x) => x.min_quantity > 1)" :key="p.min_quantity" class="text-soft">{{ money(p.amount, product.currency) }} each from {{ p.min_quantity }}</p>
    </div>
    <fieldset v-for="o in product.options" :key="o.name">
      <legend class="mb-2 font-medium">{{ o.name }}: <span class="font-normal">{{ chosen[o.name] }}</span></legend>
      <div class="flex flex-wrap gap-2">
        <label
          v-for="{ value, swatch } in o.values" :key="value"
          class="flex min-h-11 cursor-pointer items-center gap-2 rounded-theme border border-line px-4 has-checked:border-ink has-checked:ring-1 has-checked:ring-ink has-focus-visible:outline-2"
        >
          <input type="radio" :name="o.name" class="sr-only" :checked="chosen[o.name] === value" @change="choose(o.name, value)">
          <span v-if="swatch" aria-hidden="true" class="size-4 rounded-full border border-line" :style="{ background: swatch }" />{{ value }}
        </label>
      </div>
    </fieldset>
    <div class="flex gap-3">
      <input aria-label="Quantity" type="number" min="1" :max="Math.max(left, 1)" class="field w-20 shrink-0 text-center" :value="quantity || ''" @input="count">
      <button class="btn grow" :disabled="busy || !price || quantity < 1 || quantity > left">{{ left === 0 ? "Sold out" : quantity > left ? `Only ${left} left` : busy ? "Adding" : "Add to cart" }}</button>
    </div>
    <p role="status">
      <template v-if="error">{{ error }}</template>
      <template v-else-if="added">Added. <NuxtLink to="/cart" class="font-medium underline">Go to your cart</NuxtLink></template>
    </p>
  </form>
</template>
