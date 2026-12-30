<script setup lang="ts">
import { ref } from "vue"
import { go, pageStatus, useApi } from "../lib.ts"
import { EmptyNote, Field, LoadingNote, PageFrame, Status } from "../ui/index.ts"

const list = useApi("/pages")
const slug = ref("")
</script>

<template>
  <PageFrame title="Pages">
    <LoadingNote :of="list" />
    <EmptyNote v-if="list.data?.pages.length === 0">No pages yet. Start with one named home.</EmptyNote>
    <div v-else-if="list.data" class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Page</th><th>Address</th><th>Status</th></tr></thead>
        <tbody>
          <tr v-for="p in list.data.pages" :key="p.id">
            <td><a class="font-medium link" :href="`#/pages/${p.slug}`">{{ p.draft.title }}</a></td><td class="text-soft">{{ p.slug }}</td><td><Status :value="pageStatus(p)" /></td>
          </tr>
        </tbody>
      </table>
    </div>
    <form class="flex items-end gap-2" @submit.prevent="go(`pages/${slug}`)">
      <Field v-slot="{ id }" label="New page address" hint="Lowercase letters, numbers and dashes"><input :id="id" v-model="slug" class="field" placeholder="about-us"></Field>
      <button class="btn mb-6" :disabled="!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)">Add page</button>
    </form>
  </PageFrame>
</template>
