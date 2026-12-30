<script setup lang="ts">
/** The box for a discount code, or the code in use. It is not a form, so it can sit inside the checkout form. */
import type { Cart } from "@mifanwy/client"

defineProps<{ cart: Cart }>()
const { busy, error, run } = useAction()
const code = ref("")
const save = async (next: string | null) => {
  if (await run("POST", "/api/cart/discount", { code: next })) code.value = ""
}
</script>

<template>
  <div class="w-full space-y-2">
    <p v-if="cart.discount_problem" role="alert" class="font-medium">{{ cart.discount_problem }}. The total does not include it.</p>
    <p v-if="cart.discount || cart.discount_problem">
      <template v-if="cart.discount">Code <strong>{{ cart.discount.code }}</strong> is applied. </template>
      <button type="button" class="cursor-pointer py-1 underline" :disabled="busy" @click="save(null)">Remove the code</button>
    </p>
    <div v-else class="flex gap-2">
      <input
        v-model="code" aria-label="Discount code" placeholder="Discount code" class="field min-w-0 uppercase placeholder:normal-case" maxlength="30" autocomplete="off"
        @keydown.enter.prevent="code.trim() && !busy && save(code)"
      >
      <button type="button" class="btn btn-quiet px-4!" :disabled="busy || !code.trim()" @click="save(code)">Apply</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>
