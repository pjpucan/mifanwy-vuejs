<script setup lang="ts">
import { computed, ref } from "vue"
import { orderPanels } from "../addons.ts"
import { money, optionText, useApi, useSend } from "../lib.ts"
import { LoadingNote, PageFrame, Problem, Status } from "../ui/index.ts"

const props = defineProps<{ id: string }>()
const found = useApi(`/orders/${props.id}`)
const send = useSend()
const tracking = ref("")
const asking = ref(false)
const restock = ref(true)
const o = computed(() => found.data?.order)
const a = computed(() => o.value.shipping_address)
const cash = (amount: number) => money(amount, o.value.currency)
const act = (what: string, body?: unknown) => send.mutate({ path: `/orders/${props.id}/${what}`, body }, { onSettled: () => { asking.value = false } })
const refundDue = computed(() => o.value.status === "canceled" && o.value.payment_status === "paid")
const hasNextStep = computed(() =>
  o.value.status !== "canceled" && (["confirmed", "pending"].includes(o.value.status) || ["on_terms", "on_delivery"].includes(o.value.payment_status)))
</script>

<template>
  <PageFrame v-if="!o" title="Order" :back="['orders', 'orders']"><LoadingNote :of="found" /></PageFrame>
  <PageFrame v-else :title="`Order #${o.number}`" :back="['orders', 'orders']">
    <template #actions><Status :value="o.status" /><Status :value="o.payment_status" /></template>
    <Problem :error="send.error" />
    <div v-if="refundDue" class="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-100 px-4 py-3 text-amber-900">
      <p>This order was canceled but it is paid. The buyer needs a refund.</p>
      <button class="btn" :disabled="send.isPending" @click="act('cancel')">Refund {{ cash(o.total) }}</button>
    </div>
    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Item</th><th>SKU</th><th class="text-right">Quantity</th><th class="text-right">Each</th><th class="text-right">Total</th></tr></thead>
        <tbody>
          <tr v-for="l in o.lines" :key="l.id">
            <td>
              <span class="font-medium">{{ l.title }}</span> <span class="text-soft">{{ optionText(l.options) }}</span>
              <div v-if="l.customization_summary" class="text-sm text-soft">{{ l.customization_summary }}</div>
            </td>
            <td class="text-soft">{{ l.sku }}</td><td class="text-right">{{ l.quantity }}</td>
            <td class="text-right">{{ cash(l.unit_price + l.customization_unit_price) }}</td>
            <td class="text-right">{{ cash(l.total) }}</td>
          </tr>
          <tr v-if="o.discount_code"><td colspan="4" class="text-right text-soft">Discount code {{ o.discount_code }}</td><td class="text-right">{{ o.discount ? `-${cash(o.discount)}` : "Free delivery" }}</td></tr>
          <tr><td colspan="4" class="text-right text-soft">{{ o.shipping_name ? `${o.shipping_name} delivery` : "No delivery" }}</td><td class="text-right">{{ cash(o.shipping) }}</td></tr>
          <tr class="font-semibold"><td colspan="4" class="text-right">Total</td><td class="text-right">{{ cash(o.total) }}</td></tr>
        </tbody>
      </table>
    </div>
    <div class="grid gap-5 md:grid-cols-2">
      <section class="card p-4">
        <h2 class="mb-2 font-semibold">{{ a ? "Deliver to" : "Taken at the counter" }}</h2>
        <address v-if="a" class="not-italic leading-relaxed">
          {{ a.name }}<br>{{ a.line1 }}<br><template v-if="a.line2">{{ a.line2 }}<br></template>{{ a.city }} {{ a.region }} {{ a.postal_code }}<br>{{ a.country }}<br>
          <template v-if="a.phone">{{ a.phone }}<br></template>{{ o.email }}
        </address>
        <p class="mt-2 text-soft">Sold through {{ o.channel }}{{ o.external_reference ? `, order ${o.external_reference}` : "" }}</p>
        <p v-if="o.tracking" class="mt-2">Tracking: {{ o.tracking }}</p>
      </section>
      <section v-if="hasNextStep" class="card space-y-3 p-4">
        <h2 class="font-semibold">Next step</h2>
        <div v-if="o.payment_status === 'on_terms'" class="flex flex-wrap items-center justify-between gap-2">
          <p>Invoice due {{ new Date(o.due_at).toLocaleDateString() }}</p>
          <button class="btn-quiet" :disabled="send.isPending" @click="act('paid')">Invoice was paid</button>
        </div>
        <p v-if="o.payment_status === 'on_delivery' && o.status === 'confirmed'">The courier collects {{ cash(o.total) }} in cash.</p>
        <template v-if="o.payment_status === 'on_delivery' && o.status === 'shipped'">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p>Did the courier hand over {{ cash(o.total) }}?</p>
            <button class="btn" :disabled="send.isPending" @click="act('paid')">Cash received</button>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <label class="flex items-center gap-2"><input v-model="restock" type="checkbox" class="size-4 accent-brand"> Put the items back in stock</label>
            <button class="btn-quiet" :disabled="send.isPending" @click="act('returned', { restock })">Buyer refused, parcel is back</button>
          </div>
        </template>
        <form v-if="o.status === 'confirmed'" class="flex gap-2" @submit.prevent="act('ship', { tracking: tracking || null })">
          <input v-model="tracking" class="field" aria-label="Tracking number" placeholder="Tracking number (optional)">
          <button class="btn shrink-0" :disabled="send.isPending">Mark as shipped</button>
        </form>
        <template v-if="o.status !== 'shipped'">
          <div v-if="asking" class="flex flex-wrap items-center gap-2">
            <p class="grow">{{ o.payment_status === "paid" ? `Refund ${cash(o.total)} and cancel?` : "Cancel this order?" }}</p>
            <button class="btn" :disabled="send.isPending" @click="act('cancel')">Yes, cancel it</button>
            <button class="btn-quiet" @click="asking = false">Keep it</button>
          </div>
          <button v-else class="btn-quiet" @click="asking = true">Cancel order</button>
        </template>
      </section>
    </div>
    <component :is="panel" v-for="(panel, i) in orderPanels" :key="i" :order-id="id" />
  </PageFrame>
</template>
