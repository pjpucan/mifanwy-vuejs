<script setup lang="ts">
import { computed, ref } from "vue"
import { type Me, money, optionText, parseMoney, toInput, useApi, useSend } from "../lib.ts"
import { Field, LoadingNote, PageFrame, Problem, Status, UploadButton } from "../ui/index.ts"
import StockCell from "./StockCell.vue"

const props = defineProps<{ id: string; me: Me }>()
const found = useApi(`/products/${props.id}`)
const send = useSend()
const quantity = ref("1")
/** What was typed as the price, or null to show the current one. */
const typed = ref<string | null>(null)
const p = computed(() => found.data?.product)
const rules = computed<any[]>(() => p.value?.variants[0]?.prices ?? [])
const price = computed({
  get: () => typed.value ?? (rules.value[0] ? toInput(rules.value[0].amount, props.me.currency) : ""),
  set: (next) => { typed.value = next },
})
const amount = computed(() => parseMoney(price.value, props.me.currency))
const live = computed(() => p.value.status === "published")

const update = (body: object) => send.mutate({ method: "PATCH", path: `/products/${props.id}`, body })
const without = (url: string) => p.value.images.filter((x: string) => x !== url)
const savePrice = () => send.mutate(
  { method: "PUT", path: `/products/${props.id}/price`, body: { currency: props.me.currency, amount: amount.value, min_quantity: Number(quantity.value) } },
  { onSuccess: () => { typed.value = null; quantity.value = "1" } }
)
</script>

<template>
  <PageFrame v-if="!p" title="Product" :back="['products', 'products']"><LoadingNote :of="found" /></PageFrame>
  <PageFrame v-else :title="p.title" :back="['products', 'products']">
    <template #actions>
      <Status :value="p.status" />
      <button :class="live ? 'btn-quiet' : 'btn'" :disabled="send.isPending" @click="update({ status: live ? 'draft' : 'published' })">{{ live ? "Take off sale" : "Publish" }}</button>
    </template>
    <Problem :error="send.error" />
    <section class="card space-y-3 p-4">
      <h2 class="font-semibold">Pictures</h2>
      <ul v-if="p.images.length" class="flex flex-wrap gap-3">
        <li v-for="(url, i) in p.images" :key="url" class="w-32 space-y-1">
          <img :src="url" :alt="`Picture ${Number(i) + 1}`" class="aspect-square w-full rounded-md border border-line object-cover">
          <button v-if="Number(i) > 0" class="btn-quiet w-full py-1" :disabled="send.isPending" @click="update({ images: [url, ...without(url)] })">Make main</button>
          <button class="btn-quiet w-full py-1" :disabled="send.isPending" @click="update({ images: without(url) })">Remove</button>
        </li>
      </ul>
      <UploadButton label="Add picture" @done="(url) => update({ images: [...p.images, url] })" />
    </section>
    <section class="card space-y-3 p-4">
      <h2 class="font-semibold">Prices</h2>
      <ul class="space-y-1">
        <li v-for="r in rules" :key="r.min_quantity">{{ money(r.amount, me.currency) }} each {{ r.min_quantity > 1 ? `from ${r.min_quantity} units` : "" }}</li>
      </ul>
      <form class="flex flex-wrap items-end gap-3" @submit.prevent="savePrice">
        <Field v-slot="{ id: field }" label="Price each"><input :id="field" v-model="price" class="field w-32" inputmode="decimal"></Field>
        <Field v-slot="{ id: field }" label="From quantity"><input :id="field" v-model="quantity" class="field w-32" inputmode="numeric"></Field>
        <button class="btn-quiet" :disabled="amount === null || !/^[1-9]\d*$/.test(quantity) || send.isPending">Save for all variants</button>
      </form>
      <p class="text-sm text-soft">Volume prices count every colour and size of this product in the cart.</p>
    </section>
    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Variant</th><th>SKU</th><th class="text-right">Held by orders</th><th class="text-right">In stock</th></tr></thead>
        <tbody>
          <tr v-for="v in p.variants" :key="v.id">
            <td class="font-medium">{{ optionText(v.options) || "Only one" }}</td><td class="text-soft">{{ v.sku }}</td>
            <td class="text-right">{{ v.reserved }}</td><td><StockCell :key="v.stocked" :variant="v" /></td>
          </tr>
        </tbody>
      </table>
    </div>
  </PageFrame>
</template>
