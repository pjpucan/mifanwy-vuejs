<script setup lang="ts">
import { watchEffect } from "vue"

/** `back` is an address and its name. */
const props = defineProps<{ title: string; back?: [string, string] }>()
watchEffect(() => { document.title = `${props.title} | Store admin` })
</script>

<template>
  <div class="mx-auto max-w-5xl space-y-5 px-4 py-6 md:px-8 md:py-8">
    <a v-if="back" :href="`#/${back[0]}`" class="text-sm text-soft hover:underline">Back to {{ back[1] }}</a>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-2xl font-semibold">{{ title }}</h1>
      <div class="flex flex-wrap gap-2"><slot name="actions" /></div>
    </div>
    <slot />
  </div>
</template>
