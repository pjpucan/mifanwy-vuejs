<script setup lang="ts">
definePageMeta({ middleware: (to) => (to.params.slug === "home" ? navigateTo("/") : undefined) })
const data = await useContentPage(String(useRoute("slug").params.slug))
if (!data.value?.page) orErrorPage({ statusCode: 404 })
useSeoMeta({ title: () => data.value?.page?.title, description: () => data.value?.page?.description || undefined })
</script>

<template><div><PageSections v-if="data?.page" :sections="data.page.sections" :products="data.products" /></div></template>
