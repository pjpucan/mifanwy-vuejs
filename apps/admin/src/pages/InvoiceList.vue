<script setup lang="ts">
import { computed, ref } from "vue"
import { money, useApi } from "../lib.ts"
import { EmptyNote, Field, LoadingNote, PageFrame } from "../ui/index.ts"

const today = new Date()
const month = ref(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`)
const list = useApi(() => `/invoices?month=${month.value}`)
const settings = useApi("/invoice-settings")
const first = computed(() => list.data?.invoices[0])
const sign = (i: any) => (i.kind === "credit_note" ? -1 : 1)
const sum = (of: (i: any) => number) => list.data.invoices.reduce((all: number, i: any) => all + sign(i) * of(i), 0)
const pick = (e: Event) => { const { value } = e.target as HTMLInputElement; if (/^20\d\d-\d\d$/.test(value)) month.value = value }
</script>

<template>
  <PageFrame title="Invoices">
    <template #actions><a class="btn-quiet" href="#/invoices/settings">Settings</a></template>
    <p v-if="settings.data?.settings.enabled === false" class="rounded-lg bg-amber-100 px-4 py-3 text-amber-900">Invoices are turned off. The owner can turn them on in the settings.</p>
    <section v-if="list.data?.missing.length" class="rounded-lg bg-amber-100 px-4 py-3 text-amber-900">
      <h2 class="font-semibold">Orders that still need an invoice</h2>
      <p><a v-for="o in list.data.missing" :key="o.id" class="mr-3 underline" :href="`#/orders/${o.id}`">#{{ o.number }}</a></p>
    </section>
    <div class="flex flex-wrap items-end gap-3">
      <Field v-slot="{ id }" label="Month"><input :id="id" type="month" class="field" :value="month" @change="pick"></Field>
      <template v-if="first">
        <a class="btn-quiet" :href="`/admin/invoices/export?month=${month}`">Download for Excel</a>
        <a class="btn-quiet" :href="`/admin/invoices/export?month=${month}&format=json`">Download as JSON</a>
      </template>
    </div>
    <LoadingNote :of="list" />
    <EmptyNote v-if="list.data && !first">No invoices in this month.</EmptyNote>
    <div v-else-if="list.data" class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Number</th><th>Date</th><th>Order</th><th>Buyer</th><th class="text-right">Tax</th><th class="text-right">Total</th></tr></thead>
        <tbody>
          <tr v-for="i in list.data.invoices" :key="i.id">
            <td><a class="font-medium link" target="_blank" rel="noreferrer" :href="`/admin/invoices/${i.id}`">{{ i.kind === "invoice" ? "Invoice" : "Credit note" }} {{ i.number }}</a><span v-if="i.credited" class="text-soft"> (taken back)</span></td>
            <td class="whitespace-nowrap">{{ i.issued_on }}</td><td><a class="hover:underline" :href="`#/orders/${i.order_id}`">#{{ i.order_number }}</a></td><td>{{ i.buyer.name || "Walk-in buyer" }}</td>
            <td class="text-right">{{ money(sign(i) * (i.tax?.amount ?? 0), i.currency) }}</td><td class="text-right">{{ money(sign(i) * i.total, i.currency) }}</td>
          </tr>
          <tr class="font-semibold"><td colspan="4">All of this month</td><td class="text-right">{{ money(sum((i) => i.tax?.amount ?? 0), first.currency) }}</td><td class="text-right">{{ money(sum((i) => i.total), first.currency) }}</td></tr>
        </tbody>
      </table>
    </div>
  </PageFrame>
</template>
