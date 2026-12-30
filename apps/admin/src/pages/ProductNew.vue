<script setup lang="ts">
import { computed, reactive } from "vue"
import { go, type Me, parseMoney, useSend } from "../lib.ts"
import { Field, PageFrame, Problem } from "../ui/index.ts"

const props = defineProps<{ me: Me }>()
const send = useSend()
const f = reactive({ title: "", brand: "", description: "", sku_prefix: "", price: "", stock: "0" })
const options = reactive([{ name: "Colour", values: "" }, { name: "Size", values: "" }])
const slug = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

const price = computed(() => parseMoney(f.price, props.me.currency))
const parsed = computed(() => options
  .map((o) => ({ name: o.name.trim(), values: [...new Set(o.values.split(",").map((v) => v.trim()).filter(Boolean))].map((value) => ({ value })) }))
  .filter((o) => o.name && o.values.length))
const count = computed(() => parsed.value.reduce((n, o) => n * o.values.length, 1))
const ready = computed(() => f.title.trim() && f.sku_prefix.trim() && price.value !== null && /^\d+$/.test(f.stock))

const add = () => send.mutate(
  { path: "/products", body: { ...f, handle: slug(f.title), brand: f.brand || undefined, price: price.value, stock: Number(f.stock), currency: props.me.currency, options: parsed.value } },
  { onSuccess: ({ product }) => go(`products/${product.id}`) }
)
</script>

<template>
  <PageFrame title="Add product" :back="['products', 'products']">
    <form class="card max-w-2xl space-y-4 p-5" @submit.prevent="add">
      <Field v-slot="{ id }" label="Name"><input :id="id" v-model="f.title" class="field"></Field>
      <div class="grid gap-4 sm:grid-cols-2">
        <Field v-slot="{ id }" label="Brand (optional)"><input :id="id" v-model="f.brand" class="field"></Field>
        <Field v-slot="{ id }" label="SKU starts with"><input :id="id" v-model="f.sku_prefix" class="field"></Field>
        <Field v-slot="{ id }" :label="`Price (${me.currency.toUpperCase()})`"><input :id="id" v-model="f.price" class="field" inputmode="decimal"></Field>
        <Field v-slot="{ id }" label="Stock of each variant"><input :id="id" v-model="f.stock" class="field" inputmode="numeric"></Field>
      </div>
      <Field v-slot="{ id }" label="Description"><textarea :id="id" v-model="f.description" class="field" rows="3" /></Field>
      <fieldset class="space-y-2">
        <legend class="mb-1 text-sm font-medium">Options, with values separated by commas</legend>
        <div v-for="(o, i) in options" :key="i" class="flex gap-2">
          <input v-model="o.name" :aria-label="`Option ${i + 1} name`" class="field max-w-36">
          <input v-model="o.values" :aria-label="`${o.name || `Option ${i + 1}`} values`" class="field" :placeholder="i ? 'S, M, L' : 'Black, White'">
        </div>
      </fieldset>
      <Problem :error="send.error" />
      <button class="btn" :disabled="!ready || send.isPending">Add as draft with {{ count }} {{ count === 1 ? "variant" : "variants" }}</button>
    </form>
  </PageFrame>
</template>
