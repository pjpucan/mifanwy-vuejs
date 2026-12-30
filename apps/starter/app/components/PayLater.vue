<script setup lang="ts">
/** For a shopper who left the payment page without paying. */
defineProps<{ orderId: string; paymentUrl: string | null }>()
const { busy, error, run } = useAction()
</script>

<template>
  <div class="space-y-3">
    <div class="flex flex-wrap gap-3">
      <a v-if="paymentUrl" :href="paymentUrl" class="btn">Continue to payment</a>
      <button type="button" class="btn btn-quiet" :disabled="busy" @click="run('POST', `/api/orders/${orderId}/pay-another-way`)">Pay another way</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>
