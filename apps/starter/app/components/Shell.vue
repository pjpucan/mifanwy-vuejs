<script setup lang="ts">
/** Header, footer and colours around every page. `data-section` and `data-block` let the customizer find things. */
import { imageUrl } from "@mifanwy/client"
import type { SiteData } from "@mifanwy/starter-sections"

defineProps<{ site: SiteData; cartCount: number }>()
const { apiUrl } = useRuntimeConfig().public
</script>

<template>
  <div :style="theme(site.settings)" class="flex min-h-screen flex-col bg-paper text-ink">
    <header :data-section="site.id">
      <p v-if="site.settings.announcement" class="bg-accent px-5 py-2 text-center text-sm font-medium text-on-accent">{{ site.settings.announcement }}</p>
      <div class="border-b border-line">
        <div class="wrap flex flex-wrap items-center gap-x-8 gap-y-1 py-3">
          <NuxtLink to="/" class="mr-auto py-1.5 text-xl font-bold">
            <img v-if="site.settings.logo" :src="imageUrl(apiUrl, site.settings.logo)" :alt="site.settings.name" class="h-9 w-auto">
            <template v-else>{{ site.settings.name }}</template>
          </NuxtLink>
          <nav aria-label="Main" class="order-last flex w-full gap-6 overflow-x-auto md:order-none md:w-auto">
            <NuxtLink v-for="b in site.blocks" :key="b.id" :data-block="b.id" :to="b.settings.link || '/'" class="shrink-0 py-2 hover:underline">{{ b.settings.label }}</NuxtLink>
          </nav>
          <NuxtLink to="/cart" class="py-2 font-medium hover:underline">Cart{{ cartCount > 0 ? ` (${cartCount})` : "" }}</NuxtLink>
        </div>
      </div>
    </header>
    <main class="grow"><slot /></main>
    <footer :data-section="site.id" class="mt-auto border-t border-line">
      <div class="wrap flex flex-wrap justify-between gap-4 py-8 text-sm text-soft">
        <p class="max-w-prose whitespace-pre-line">{{ site.settings.footer || site.settings.name }}</p>
      </div>
    </footer>
  </div>
</template>
