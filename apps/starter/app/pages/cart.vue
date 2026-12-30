<script setup lang="ts">
const { data, error } = await useCart()
orErrorPage(error.value)
const cart = computed(() => data.value?.cart)
useSeoMeta({ title: "Cart", robots: "noindex" })
</script>

<template>
  <div v-if="!cart?.lines.length" class="wrap space-y-6 py-16"><h1 class="text-3xl font-bold">Your cart is empty</h1><NuxtLink to="/products" class="btn">See the products</NuxtLink></div>
  <div v-else class="wrap max-w-4xl! py-12">
    <h1 class="mb-6 text-3xl font-bold">Your cart</h1>
    <ul class="divide-y divide-line border-y border-line">
      <li v-for="l in cart.lines" :key="l.id" class="flex gap-4 py-5">
        <StorePicture :src="l.image" alt="" class="size-20 shrink-0" />
        <div class="flex grow flex-wrap items-start justify-between gap-3">
          <div>
            <NuxtLink :to="`/products/${l.handle}`" class="font-medium hover:underline">{{ l.title }}</NuxtLink>
            <p class="text-soft">{{ optionText(l.options) }}</p>
            <p v-if="l.customization_summary" class="text-soft">{{ l.customization_summary }}</p>
            <p v-if="!l.for_sale" class="font-medium">No longer for sale. Remove it to check out.</p>
          </div>
          <div class="flex items-start gap-5">
            <CartQuantity :line-id="l.id" :title="l.title" :quantity="l.quantity" />
            <p class="min-w-24 pt-2.5 text-right tabular-nums">{{ money(l.total, cart.currency) }}</p>
          </div>
        </div>
      </li>
    </ul>
    <div class="mt-6 flex flex-col items-end gap-4">
      <div class="w-full sm:max-w-sm"><DiscountCode :cart="cart" /></div>
      <p v-if="cart.discount?.amount">Discount -{{ money(cart.discount.amount, cart.currency) }}</p>
      <p v-if="cart.discount?.free_shipping">Free delivery</p>
      <p class="text-xl font-semibold">Subtotal {{ money(cart.items_total, cart.currency) }}</p>
      <NuxtLink to="/checkout" class="btn w-full sm:w-auto">Go to checkout</NuxtLink>
    </div>
  </div>
</template>
