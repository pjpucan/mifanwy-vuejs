<script setup lang="ts">
/** The invoices of one order, with a way to correct them. */
import { computed, ref } from "vue"
import { money, parseMoney, useApi, useSend } from "../lib.ts"
import { Field, Problem } from "../ui/index.ts"

const props = defineProps<{ orderId: string }>()
const list = useApi(`/orders/${props.orderId}/invoices`)
const found = useApi(`/orders/${props.orderId}`)
const send = useSend()
const making = ref<{ name: string; tax_id: string; address: string; withheld: string } | null>(null)
const taking = ref<{ id: string; reason: string } | null>(null)

const order = computed(() => found.data?.order)
const invoices = computed<any[]>(() => list.data?.invoices ?? [])
const open = computed(() => invoices.value.some((i) => i.kind === "invoice" && !i.credited))
const may = computed(() => list.data?.enabled && !open.value && ["confirmed", "shipped"].includes(order.value?.status))
const withheld = computed(() => (making.value?.withheld ? parseMoney(making.value.withheld, order.value.currency) : 0))

const start = () => {
  const last = invoices.value.findLast((i) => i.kind === "invoice")?.buyer
  making.value = { name: last?.name ?? "", tax_id: last?.tax_id ?? "", address: last?.address ?? "", withheld: "" }
}
const issue = () => {
  const { name, tax_id, address } = making.value!
  send.mutate(
    { path: `/orders/${props.orderId}/invoices`, body: { ...(name.trim() && { buyer: { name, tax_id, address } }), withheld: withheld.value } },
    { onSuccess: () => { making.value = null } }
  )
}
const takeBack = () => send.mutate({ path: `/invoices/${taking.value!.id}/credit`, body: { reason: taking.value!.reason } }, { onSuccess: () => { taking.value = null } })
</script>

<template>
  <section v-if="order && list.data && (list.data.enabled || invoices.length)" class="card overflow-x-auto">
    <div class="flex flex-wrap items-center justify-between gap-3 p-4">
      <h2 class="font-semibold">Invoices</h2>
      <button v-if="may && !making" class="btn-quiet" @click="start">Make an invoice</button>
    </div>
    <div v-if="send.error" class="px-4 pb-4"><Problem :error="send.error" /></div>
    <form v-if="making && may" class="grid gap-4 border-t border-line p-4 md:grid-cols-2" @submit.prevent="issue">
      <Field v-slot="{ id }" label="Buyer" hint="Leave empty to use the name and address on the order."><input :id="id" v-model="making.name" class="field"></Field>
      <Field v-slot="{ id }" label="Buyer's tax number (optional)"><input :id="id" v-model="making.tax_id" class="field" :disabled="!making.name.trim()"></Field>
      <Field v-slot="{ id }" label="Buyer's address"><textarea :id="id" v-model="making.address" rows="2" class="field" :disabled="!making.name.trim()" /></Field>
      <Field v-slot="{ id }" label="Tax the buyer holds back (optional)"><input :id="id" v-model="making.withheld" class="field" inputmode="decimal"></Field>
      <div class="flex gap-2 md:col-span-2">
        <button class="btn" :disabled="send.isPending || withheld === null">Issue the invoice</button>
        <button type="button" class="btn-quiet" @click="making = null">Not now</button>
      </div>
    </form>
    <table v-if="invoices.length" class="table border-t border-line">
      <thead><tr><th>Number</th><th>Date</th><th class="text-right">Tax</th><th class="text-right">Total</th><th><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>
        <tr v-for="i in invoices" :key="i.id">
          <td class="font-medium">{{ i.kind === "invoice" ? "Invoice" : "Credit note" }} {{ i.number }}<span v-if="i.credited" class="font-normal text-soft"> (taken back)</span></td>
          <td class="whitespace-nowrap">{{ i.issued_on }}</td>
          <td class="text-right">{{ i.tax ? money(i.tax.amount, i.currency) : "None" }}</td><td class="text-right">{{ money(i.total, i.currency) }}</td>
          <td class="text-right whitespace-nowrap">
            <a class="btn-quiet py-1" target="_blank" rel="noreferrer" :href="`/admin/invoices/${i.id}`">View</a>
            <button v-if="i.kind === 'invoice' && !i.credited && list.data.enabled" class="btn-quiet ml-2 py-1" @click="taking = { id: i.id, reason: '' }">Take back</button>
          </td>
        </tr>
      </tbody>
    </table>
    <form v-if="taking && open" class="flex flex-wrap items-end gap-3 border-t border-line p-4" @submit.prevent="takeBack">
      <div class="grow"><Field v-slot="{ id }" label="Why take it back?" hint="This makes a credit note. You can then make a corrected invoice."><input :id="id" v-model="taking.reason" class="field"></Field></div>
      <button class="btn" :disabled="send.isPending || taking.reason.trim().length < 3">Make the credit note</button>
      <button type="button" class="btn-quiet" @click="taking = null">Keep the invoice</button>
    </form>
  </section>
</template>
