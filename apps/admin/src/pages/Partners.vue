<script setup lang="ts">
import { computed, ref } from "vue"
import { type PageProps, useApi, useSend } from "../lib.ts"
import { Field, LoadingNote, PageFrame, Problem } from "../ui/index.ts"
import VendorRow from "./VendorRow.vue"

defineProps<PageProps>()
const companies = useApi("/companies")
const groups = useApi("/price-groups")
const vendors = useApi("/vendors")
const send = useSend()
const c = ref({ name: "", group: "", terms: "" })
const v = ref({ name: "", percent: "" })
const groupName = (id: string | null) => groups.data?.price_groups.find((g: any) => g.id === id)?.name ?? "Public prices"
const percent = computed(() => (/^\d{1,3}(\.\d{1,2})?$/.test(v.value.percent) ? Number(v.value.percent) : null))

const addCompany = () => send.mutate(
  { path: "/companies", body: { name: c.value.name, price_group_id: c.value.group || undefined, payment_terms_days: c.value.terms ? Number(c.value.terms) : undefined } },
  { onSuccess: () => { c.value = { name: "", group: "", terms: "" } } }
)
const addVendor = () => {
  const handle = v.value.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  send.mutate({ path: "/vendors", body: { name: v.value.name, handle, commission_bps: Math.round(percent.value! * 100) } }, { onSuccess: () => { v.value = { name: "", percent: "" } } })
}
</script>

<template>
  <PageFrame title="Companies and vendors">
    <Problem :error="send.error" />
    <section class="card overflow-x-auto">
      <h2 class="px-4 py-3 font-semibold">Companies that buy from you</h2>
      <LoadingNote :of="companies" />
      <table v-if="companies.data?.companies.length" class="table border-t border-line">
        <thead><tr><th>Company</th><th>Prices</th><th>Payment</th></tr></thead>
        <tbody>
          <tr v-for="x in companies.data.companies" :key="x.id"><td class="font-medium">{{ x.name }}</td><td>{{ groupName(x.price_group_id) }}</td><td>{{ x.payment_terms_days ? `Invoice, ${x.payment_terms_days} days` : "At checkout" }}</td></tr>
        </tbody>
      </table>
      <form class="grid items-end gap-3 border-t border-line p-4 sm:grid-cols-4" @submit.prevent="addCompany">
        <Field v-slot="{ id: field }" label="Name"><input :id="field" v-model="c.name" class="field"></Field>
        <Field v-slot="{ id: field }" label="Prices">
          <select :id="field" v-model="c.group" class="field">
            <option value="">Public prices</option>
            <option v-for="g in groups.data?.price_groups" :key="g.id" :value="g.id">{{ g.name }}</option>
          </select>
        </Field>
        <Field v-slot="{ id: field }" label="Days to pay (optional)"><input :id="field" v-model="c.terms" class="field" inputmode="numeric"></Field>
        <button class="btn" :disabled="!c.name.trim() || !/^\d*$/.test(c.terms) || send.isPending">Add company</button>
      </form>
    </section>
    <section class="card overflow-x-auto">
      <h2 class="px-4 py-3 font-semibold">Vendors that sell on your store</h2>
      <LoadingNote :of="vendors" />
      <table v-if="vendors.data?.vendors.length" class="table border-t border-line">
        <thead><tr><th>Vendor</th><th class="text-right">Your share</th><th class="text-right">Sold</th><th class="text-right">Owed to vendor</th></tr></thead>
        <tbody><VendorRow v-for="x in vendors.data.vendors" :key="x.id" :vendor="x" :currency="me.currency" /></tbody>
      </table>
      <form class="grid items-end gap-3 border-t border-line p-4 sm:grid-cols-4" @submit.prevent="addVendor">
        <Field v-slot="{ id: field }" label="Name"><input :id="field" v-model="v.name" class="field"></Field>
        <Field v-slot="{ id: field }" label="Your share of sales (%)"><input :id="field" v-model="v.percent" class="field" inputmode="decimal"></Field>
        <button class="btn" :disabled="!v.name.trim() || percent === null || percent > 100 || send.isPending">Add vendor</button>
      </form>
    </section>
  </PageFrame>
</template>
