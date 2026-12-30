<script setup lang="ts">
import type { NuxtError } from "#app"

const props = defineProps<{ error: NuxtError }>()
const missing = computed(() => props.error.statusCode === 404)
useHead({ title: () => (missing.value ? "Page not found" : "Something went wrong") })
</script>

<template>
  <NuxtLayout>
    <div class="wrap space-y-6 py-16">
      <h1 class="text-3xl font-bold">{{ missing ? "This page does not exist" : "The store did not answer" }}</h1>
      <p v-if="!missing">Try again in a moment.</p>
      <button type="button" class="btn" @click="clearError({ redirect: '/' })">Go to the front page</button>
    </div>
  </NuxtLayout>
</template>
