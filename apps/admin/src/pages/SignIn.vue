<script setup lang="ts">
import { useQueryClient } from "@tanstack/vue-query"
import { reactive, ref } from "vue"
import { api } from "../lib.ts"
import { Field, Problem } from "../ui/index.ts"

const client = useQueryClient()
const f = reactive({ email: "", password: "" })
const error = ref<Error | null>(null)
const busy = ref(false)
const signIn = async () => {
  busy.value = true
  error.value = null
  try {
    await api("POST", "/sign-in", f)
    await client.resetQueries()
  } catch (problem) {
    error.value = problem as Error
  }
  busy.value = false
}
</script>

<template>
  <main class="grid min-h-screen place-items-center p-4">
    <form class="card w-full max-w-sm space-y-4 p-6" @submit.prevent="signIn">
      <h1 class="text-xl font-semibold">Sign in to your store</h1>
      <Field v-slot="{ id }" label="Email"><input :id="id" v-model="f.email" type="email" autocomplete="username" class="field"></Field>
      <Field v-slot="{ id }" label="Password"><input :id="id" v-model="f.password" type="password" autocomplete="current-password" class="field"></Field>
      <Problem :error="error" />
      <button class="btn w-full" :disabled="busy || !f.email || !f.password">Sign in</button>
    </form>
  </main>
</template>
