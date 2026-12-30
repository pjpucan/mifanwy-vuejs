<script setup lang="ts">
import { computed, ref } from "vue"
import { money, type PageProps, parseMoney, useApi, useSend } from "../lib.ts"
import { EmptyNote, Field, LoadingNote, PageFrame, Problem, Status } from "../ui/index.ts"

const props = defineProps<PageProps>()
const list = useApi("/discounts")
const send = useSend()
const blank = () => ({ code: "", kind: "percent", value: "", min: "", starts: "", ends: "", limit: "", once: false })
const f = ref(blank())
const value = computed(() => {
  if (f.value.kind === "free_shipping") return 0
  if (f.value.kind === "amount") return parseMoney(f.value.value, props.me.currency)
  return /^\d{1,3}(\.\d{1,2})?$/.test(f.value.value) ? Math.round(Number(f.value.value) * 100) : null
})
const min = computed(() => (f.value.min ? parseMoney(f.value.min, props.me.currency) : undefined))
const ready = computed(() => f.value.code.trim() && value.value !== null && min.value !== null && /^\d*$/.test(f.value.limit))

const day = (date: string) => new Date(date).toLocaleDateString()
const gives = (d: any) => (d.kind === "percent" ? `${d.value / 100}% off` : d.kind === "amount" ? `${money(d.value, d.currency)} off` : "Free delivery")
const state = (d: any) => {
  const now = new Date()
  if (!d.active) return "turned off"
  if (d.ends_at && new Date(d.ends_at) <= now) return "ended"
  if (d.usage_limit && d.uses >= d.usage_limit) return "used up"
  return d.starts_at && new Date(d.starts_at) > now ? "not started" : "active"
}
const rules = (d: any) => [
  d.min_subtotal && `From ${money(d.min_subtotal, d.currency)}`, d.once_per_buyer && "Once per buyer",
  d.starts_at && `Starts ${day(d.starts_at)}`, d.ends_at && `Ends ${day(d.ends_at)}`,
].filter(Boolean).join(". ")

const make = () => {
  // Dates are whole days where the seller is, so a code still works on its last day.
  const at = (date: string, time: string) => (date ? new Date(`${date}T${time}`).toISOString() : undefined)
  const { code, kind, starts, ends, limit, once } = f.value
  send.mutate({ path: "/discounts", body: {
    code, kind, value: value.value, min_subtotal: min.value, starts_at: at(starts, "00:00:00"), ends_at: at(ends, "23:59:59"),
    usage_limit: limit ? Number(limit) : undefined, once_per_buyer: once,
  } }, { onSuccess: () => { f.value = blank() } })
}
</script>

<template>
  <PageFrame title="Discount codes">
    <Problem :error="send.error" />
    <LoadingNote :of="list" />
    <EmptyNote v-if="list.data?.discounts.length === 0">No codes yet. Make your first one below.</EmptyNote>
    <div v-else-if="list.data" class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Code</th><th>Gives</th><th>Status</th><th class="text-right">Used</th><th class="text-right">Discount given</th><th class="text-right">Sales with it</th><th><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>
          <tr v-for="d in list.data.discounts" :key="d.id">
            <td class="font-medium">{{ d.code }}</td>
            <td>{{ gives(d) }}<div v-if="rules(d)" class="text-sm text-soft">{{ rules(d) }}</div></td>
            <td><Status :value="state(d)" /></td>
            <td class="text-right whitespace-nowrap">{{ d.uses }}{{ d.usage_limit ? ` of ${d.usage_limit}` : "" }}</td>
            <td class="text-right">{{ money(d.given, d.currency) }}</td><td class="text-right">{{ money(d.sales, d.currency) }}</td>
            <td class="text-right whitespace-nowrap">
              <button class="btn-quiet py-1" :aria-label="`Turn ${d.active ? 'off' : 'on'} ${d.code}`" :disabled="send.isPending" @click="send.mutate({ method: 'PATCH', path: `/discounts/${d.id}`, body: { active: !d.active } })">{{ d.active ? "Turn off" : "Turn on" }}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <form class="card space-y-4 p-4" @submit.prevent="make">
      <h2 class="font-semibold">Make a code</h2>
      <div class="grid gap-4 md:grid-cols-3">
        <Field v-slot="{ id: field }" label="Code" hint="Letters, numbers and dashes."><input :id="field" v-model="f.code" class="field uppercase" maxlength="30" autocomplete="off"></Field>
        <Field v-slot="{ id: field }" label="What it gives">
          <select :id="field" v-model="f.kind" class="field">
            <option value="percent">A percentage off</option><option value="amount">An amount off</option><option value="free_shipping">Free delivery</option>
          </select>
        </Field>
        <Field v-if="f.kind !== 'free_shipping'" v-slot="{ id: field }" :label="f.kind === 'percent' ? 'Percent off' : `Amount off (${me.currency.toUpperCase()})`"><input :id="field" v-model="f.value" class="field" inputmode="decimal"></Field>
      </div>
      <div class="grid gap-4 md:grid-cols-4">
        <Field v-slot="{ id: field }" label="Smallest order (optional)"><input :id="field" v-model="f.min" class="field" inputmode="decimal"></Field>
        <Field v-slot="{ id: field }" label="First day (optional)"><input :id="field" v-model="f.starts" type="date" class="field"></Field>
        <Field v-slot="{ id: field }" label="Last day (optional)"><input :id="field" v-model="f.ends" type="date" class="field"></Field>
        <Field v-slot="{ id: field }" label="Total uses (optional)"><input :id="field" v-model="f.limit" class="field" inputmode="numeric"></Field>
      </div>
      <label class="flex items-center gap-2"><input v-model="f.once" type="checkbox" class="size-4 accent-brand"> Each buyer can use it once, checked by email</label>
      <p class="text-soft">Codes do not work together with company prices. Vendors are still paid their share of the full price.</p>
      <button class="btn" :disabled="!ready || send.isPending">Make the code</button>
    </form>
  </PageFrame>
</template>
