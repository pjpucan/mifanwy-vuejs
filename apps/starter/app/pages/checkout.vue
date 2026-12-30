<script setup lang="ts">
const { data, error } = await useFetch("/api/checkout", { key: "checkout" })
orErrorPage(error.value)
if (!data.value?.checkout) await navigateTo("/cart")
useSeoMeta({ title: "Checkout", robots: "noindex" })
</script>

<template>
  <div class="wrap max-w-5xl! py-12">
    <h1 class="mb-8 text-3xl font-bold">Checkout</h1>
    <CheckoutForm v-if="data?.checkout" v-bind="data.checkout" />
    <p v-else>Your cart is empty. <NuxtLink to="/products" class="underline">See the products</NuxtLink></p>
  </div>
</template>
