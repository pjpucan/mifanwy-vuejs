<script setup lang="ts">
import { type Cart, type CheckoutOptions, type Tax, taxInside } from "@mifanwy/client"
import { countries, locale } from "../config.ts"

const props = defineProps<{ cart: Cart; options: CheckoutOptions; tax: Tax | null }>()
const { busy, error, run } = useAction()
const shippingId = ref(props.options.shipping[0]?.id)
const payment = ref(props.options.payment[0]?.code)
const shipping = computed(() => props.options.shipping.find((s) => s.id === shippingId.value))
const total = computed(() => props.cart.items_total + (shipping.value?.amount ?? 0))
const cash = (amount: number) => money(amount, props.cart.currency)
const countryName = (code: string) => new Intl.DisplayNames(locale, { type: "region" }).of(code)
const choice = "flex min-h-14 cursor-pointer items-center gap-3 rounded-theme border border-line px-4 py-3 has-checked:border-ink"

const order = (e: Event) =>
  run("POST", "/api/checkout", { ...Object.fromEntries(new FormData(e.currentTarget as HTMLFormElement)), expected_total: total.value })
</script>

<template>
  <form class="grid gap-10 md:grid-cols-[1fr_20rem]" @submit.prevent="order">
    <div class="space-y-10">
      <fieldset class="space-y-4">
        <legend class="mb-4 text-xl font-semibold">Where to send it</legend>
        <CheckoutInput label="Email" name="email" type="email" autocomplete="email" />
        <CheckoutInput label="Full name" name="name" autocomplete="name" />
        <CheckoutInput label="Phone" name="phone" type="tel" autocomplete="tel" />
        <CheckoutInput label="Address" name="line1" autocomplete="address-line1" />
        <CheckoutInput label="Apartment, barangay or landmark" name="line2" autocomplete="address-line2" optional />
        <div class="grid gap-4 sm:grid-cols-3">
          <CheckoutInput label="City" name="city" autocomplete="address-level2" />
          <CheckoutInput label="Province" name="region" autocomplete="address-level1" optional />
          <CheckoutInput label="Postal code" name="postal_code" autocomplete="postal-code" />
        </div>
        <label v-if="countries.length > 1" class="block"><span class="mb-1.5 block font-medium">Country</span>
          <select name="country" class="field"><option v-for="c in countries" :key="c" :value="c">{{ countryName(c) }}</option></select>
        </label>
        <input v-else type="hidden" name="country" :value="countries[0]">
      </fieldset>
      <fieldset class="space-y-4">
        <legend class="mb-4 text-xl font-semibold">Delivery</legend>
        <p v-if="!options.shipping.length">This store has no delivery options yet.</p>
        <label v-for="s in options.shipping" :key="s.id" :class="choice">
          <input v-model="shippingId" type="radio" class="size-4 accent-ink" required name="shipping" :value="s.id">
          <span class="grow"><span class="font-medium">{{ s.name }}</span><br><span class="text-soft">{{ s.description }}</span></span>{{ s.amount ? cash(s.amount) : "Free" }}
        </label>
      </fieldset>
      <fieldset class="space-y-4">
        <legend class="mb-4 text-xl font-semibold">Payment</legend>
        <p v-if="!options.payment.length">This store has no way to pay yet.</p>
        <label v-for="p in options.payment" :key="p.code" :class="choice">
          <input v-model="payment" type="radio" class="size-4 accent-ink" required name="payment" :value="p.code">{{ p.name }}
        </label>
      </fieldset>
    </div>
    <aside class="h-fit space-y-4 rounded-theme bg-tint p-5 md:sticky md:top-6">
      <h2 class="text-xl font-semibold">Your order</h2>
      <ul class="space-y-2">
        <li v-for="l in cart.lines" :key="l.id" class="flex justify-between gap-3">
          <span>{{ l.quantity }} x {{ l.title }} <span class="text-soft">{{ optionText(l.options) }}</span></span><span class="tabular-nums">{{ cash(l.total) }}</span>
        </li>
      </ul>
      <div class="border-t border-line pt-3"><DiscountCode :cart="cart" /></div>
      <dl class="space-y-1 border-t border-line pt-3">
        <div v-if="cart.discount?.amount" class="flex justify-between"><dt>Discount</dt><dd>-{{ cash(cart.discount.amount) }}</dd></div>
        <div class="flex justify-between"><dt>Delivery</dt><dd>{{ shipping?.amount ? cash(shipping.amount) : "Free" }}</dd></div>
        <div class="flex justify-between text-lg font-semibold"><dt>Total</dt><dd>{{ cash(total) }}</dd></div>
        <div v-if="tax" class="flex justify-between text-soft"><dt>{{ tax.name }} included</dt><dd>{{ cash(taxInside(total, tax)) }}</dd></div>
      </dl>
      <p v-if="error" role="alert" class="font-medium">{{ error }}</p>
      <button class="btn w-full" :disabled="busy || !shipping || !options.payment.length">{{ busy ? "Placing your order" : "Place order" }}</button>
    </aside>
  </form>
</template>
