<script setup lang="ts">
import { useQueryClient } from "@tanstack/vue-query"
import { computed } from "vue"
import { addonPages } from "./addons.ts"
import { api, type Me, useApi, useRoute } from "./lib.ts"
import type { AdminPage } from "./pages/index.ts"
import Discounts from "./pages/Discounts.vue"
import Orders from "./pages/Orders.vue"
import Pages from "./pages/Pages.vue"
import Partners from "./pages/Partners.vue"
import Products from "./pages/Products.vue"
import SignIn from "./pages/SignIn.vue"

const pages: AdminPage[] = [
  { path: "orders", label: "Orders", permission: "orders", page: Orders },
  { path: "products", label: "Products", permission: "catalog", page: Products },
  { path: "discounts", label: "Discount codes", permission: "catalog", page: Discounts },
  { path: "pages", label: "Pages", permission: "content", fullScreen: true, page: Pages },
  { path: "partners", label: "Companies and vendors", permission: "partners", page: Partners },
  ...addonPages,
]

const me = useApi<Me>("/me")
const client = useQueryClient()
const route = useRoute()
const id = computed(() => route.value[1] || undefined)
const allowed = computed(() => pages.filter((p) => me.data?.staff.permissions.includes(p.permission)))
const current = computed(() => allowed.value.find((p) => p.path === route.value[0]) ?? allowed.value[0]!)
const signOut = async () => { await api("POST", "/sign-out", {}); client.clear(); location.reload() }
</script>

<template>
  <SignIn v-if="me.error" />
  <template v-else-if="me.data">
    <component :is="current.page" v-if="current.fullScreen && id" :id="id" :key="id" :me="me.data" />
    <div v-else class="md:flex">
      <nav aria-label="Admin" class="on-dark flex flex-wrap gap-1 bg-brand p-3 text-wash md:sticky md:top-0 md:h-screen md:w-56 md:shrink-0 md:flex-col md:flex-nowrap md:p-4">
        <a
          v-for="p in allowed" :key="p.path" :href="`#/${p.path}`" :aria-current="p === current ? 'page' : undefined"
          class="rounded-md px-3 py-2" :class="p === current ? 'bg-mango font-medium text-ink' : 'hover:bg-brand-dark'"
        >{{ p.label }}</a>
        <div class="flex items-center gap-2 md:mt-auto md:block">
          <p class="hidden truncate px-3 text-sm text-wash/80 md:block">{{ me.data.staff.email }}</p>
          <button class="cursor-pointer rounded-md px-3 py-2 text-left hover:bg-brand-dark" @click="signOut">Sign out</button>
        </div>
      </nav>
      <main class="min-w-0 grow"><component :is="current.page" :id="id" :key="id" :me="me.data" /></main>
    </div>
  </template>
</template>
