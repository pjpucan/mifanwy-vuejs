<script setup lang="ts">
const [{ data: found }, { data: cart }] = await Promise.all([useSite(), useCart()])
const site = computed(() => found.value?.site ?? blankSite)
const count = computed(() => cart.value?.cart?.lines.reduce((n, l) => n + l.quantity, 0) ?? 0)
useHead({ titleTemplate: (title) => (title ? `${title} | ${site.value.settings.name}` : site.value.settings.name) })
</script>

<template><Shell :site="site" :cart-count="count"><slot /></Shell></template>
