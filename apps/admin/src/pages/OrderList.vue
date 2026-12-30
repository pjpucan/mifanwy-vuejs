<script setup lang="ts">
import { money, useApi } from "../lib.ts"
import { EmptyNote, LoadingNote, PageFrame, Status } from "../ui/index.ts"

const list = useApi("/orders")
</script>

<template>
  <PageFrame title="Orders">
    <LoadingNote :of="list" />
    <EmptyNote v-if="list.data?.orders.length === 0">No orders yet. They appear here as soon as a shopper checks out.</EmptyNote>
    <div v-else-if="list.data" class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Order</th><th>Buyer</th><th>Status</th><th>Payment</th><th class="text-right">Total</th></tr></thead>
        <tbody>
          <tr v-for="o in list.data.orders" :key="o.id">
            <td><a class="font-medium link" :href="`#/orders/${o.id}`">#{{ o.number }}</a></td>
            <td>{{ o.email ?? "Walk-in buyer" }}</td><td><Status :value="o.status" /></td><td><Status :value="o.payment_status" /></td>
            <td class="text-right">{{ money(o.total, o.currency) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </PageFrame>
</template>
