<script setup lang="ts">
import { computed } from "vue"
import { type Me, useApi } from "../lib.ts"
import { LoadingNote, PageFrame } from "../ui/index.ts"
import PageEditor from "./PageEditor.vue"
import type { Definitions, SavedPage, SavedSite } from "./types.ts"

defineProps<{ slug: string; me: Me }>()
const pages = useApi<{ pages: SavedPage[] }>("/pages")
const types = useApi<Definitions>("/section-types")
const site = useApi<{ site: SavedSite }>("/site")
const waiting = computed(() => [pages, types, site].find((q) => q.error) ?? pages)
</script>

<template>
  <PageEditor
    v-if="pages.data && types.data && site.data"
    :slug="slug" :me="me" :pages="pages.data.pages" :saved-site="site.data.site" :types="types.data.section_types" :site-type="types.data.site_type"
  />
  <PageFrame v-else title="Page" :back="['pages', 'pages']"><LoadingNote :of="waiting" /></PageFrame>
</template>
