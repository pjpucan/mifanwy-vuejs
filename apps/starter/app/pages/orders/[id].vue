<script setup lang="ts">
const id = String(useRoute("orders-id").params.id)
const { data, error } = await useFetch(`/api/orders/${encodeURIComponent(id)}`, { key: `order ${id}` })
orErrorPage(error.value)
const order = computed(() => data.value?.order)
const cash = (amount: number) => money(amount, order.value!.currency)
// The address is a secret, so it must not reach search engines or other sites.
useSeoMeta({ title: "Your order", robots: "noindex", referrer: "no-referrer" })

const news = {
  pending: "We are waiting for your payment.",
  confirmed: "Thank you. Your order is confirmed.",
  shipped: "Your order is on its way.",
  canceled: "This order was canceled.",
  returned: "This parcel came back to us.",
}
</script>

<template>
  <div v-if="order" class="wrap max-w-3xl! space-y-8 py-12">
    <div>
      <h1 class="text-3xl font-bold">Order {{ order.number }}</h1>
      <p class="mt-2 text-lg">{{ news[order.status] }}</p>
      <p v-if="order.payment_status === 'on_delivery'">Please have {{ cash(order.total) }} in cash ready for the courier.</p>
      <p v-if="order.tracking">Tracking number: {{ order.tracking }}</p>
    </div>
    <PayLater v-if="order.status === 'pending'" :order-id="order.id" :payment-url="order.payment_url" />
    <ul class="divide-y divide-line border-y border-line">
      <li v-for="l in order.lines" :key="l.id" class="flex justify-between gap-4 py-4">
        <span>{{ l.quantity }} x {{ l.title }} <span class="text-soft">{{ optionText(l.options) }}</span></span><span class="tabular-nums">{{ cash(l.total) }}</span>
      </li>
    </ul>
    <div class="flex flex-wrap justify-between gap-6">
      <address v-if="order.shipping_address" class="not-italic leading-relaxed">
        {{ order.shipping_address.name }}<br>{{ order.shipping_address.line1 }}<br>
        <template v-if="order.shipping_address.line2">{{ order.shipping_address.line2 }}<br></template>
        {{ order.shipping_address.city }} {{ order.shipping_address.region }} {{ order.shipping_address.postal_code }}
      </address>
      <p class="text-right">
        <template v-if="order.discount > 0">Discount {{ order.discount_code }} -{{ cash(order.discount) }}<br></template>
        Delivery {{ order.shipping ? cash(order.shipping) : "Free" }}<br><span class="text-xl font-semibold">Total {{ cash(order.total) }}</span>
      </p>
    </div>
    <section v-if="data?.invoices.length">
      <h2 class="mb-2 text-xl font-semibold">Invoices</h2>
      <ul class="space-y-1">
        <li v-for="i in data.invoices" :key="i.id">
          <a class="underline" target="_blank" :href="`/orders/${order.id}/invoices/${i.id}`">{{ i.kind === "invoice" ? "Invoice" : "Credit note" }} {{ i.number }}</a>
          <span v-if="i.credited" class="text-soft"> (taken back)</span>
        </li>
      </ul>
    </section>
  </div>
</template>
