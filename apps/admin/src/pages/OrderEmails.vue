<script setup lang="ts">
/** The messages sent about one order. Shows nothing when the server has no email add-on. */
import { useApi, useSend } from "../lib.ts"
import { Problem, Status } from "../ui/index.ts"

const props = defineProps<{ orderId: string }>()
const list = useApi(`/orders/${props.orderId}/emails`)
const send = useSend()
const names: Record<string, string> = {
  confirmed: "Order confirmed", shipped: "Order shipped", canceled: "Order canceled",
  shop_new_order: "New order, to the shop", shop_refund_needed: "Refund needed, to the shop",
}
</script>

<template>
  <section v-if="list.data?.emails.length" class="card overflow-x-auto">
    <h2 class="px-4 pt-4 font-semibold">Emails</h2>
    <Problem :error="send.error" />
    <table class="table">
      <thead><tr><th>Message</th><th>To</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>
        <tr v-for="m in list.data.emails" :key="m.id">
          <td class="font-medium">{{ names[m.kind] ?? m.kind }}</td>
          <td>{{ m.to }}</td>
          <td><Status :value="m.status" /><p v-if="m.status !== 'sent' && m.last_error" class="mt-1 max-w-sm text-sm text-soft">{{ m.last_error }}</p></td>
          <td class="text-right whitespace-nowrap">
            <a class="btn-quiet mr-2 py-1" target="_blank" rel="noreferrer" :href="`/admin/orders/${orderId}/emails/${m.kind}/preview`">View</a>
            <button class="btn-quiet py-1" :disabled="send.isPending || (m.status === 'waiting' && !m.last_error)" @click="send.mutate({ path: `/orders/${orderId}/emails/${m.kind}/resend` })">Send again</button>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</template>
