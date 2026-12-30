<script setup lang="ts">
import { ref, watch } from "vue"
import { useSend } from "../lib.ts"
import { Field, Problem } from "../ui/index.ts"

const props = defineProps<{ found: any; mayEdit: boolean }>()
const s = ref<any>({ ...props.found.settings })
const rate = ref(String(props.found.settings.rate_bps / 100))
const numbers = ref({ invoice: String(props.found.next_invoice), credit: String(props.found.next_credit_note), last: String(props.found.settings.last_number ?? "") })
const problem = ref<Error | null>(null)
const send = useSend()
// Takes the "Saved" note away once something changes again.
watch([s, rate, numbers], () => send.reset(), { deep: true })

type Row = { name: string; label: string; hint?: string }
const business: Row[] = [
  { name: "registered_name", label: "Registered name" },
  { name: "trade_name", label: "Trade name (optional)" },
  { name: "tax_id", label: "Tax number", hint: props.found.tax_id_hint ?? undefined },
]
const wording: Row[] = [
  { name: "title", label: "Title" },
  { name: "credit_note_title", label: "Title of a credit note" },
  { name: "registered_label", label: "Before the tax number, when registered" },
  { name: "unregistered_label", label: "Before the tax number, when not registered" },
  { name: "unregistered_note", label: "Note when not registered" },
  { name: "credit_note_note", label: "Note on credit notes" },
  { name: "withholding_label", label: "Line for tax the buyer holds back", hint: "Leave empty for no such line." },
]

const save = () => {
  const whole = (value: string) => /^[1-9]\d{0,8}$/.test(value)
  const n = numbers.value
  const bad = !/^\d{1,2}(\.\d{1,2})?$/.test(rate.value) ? "Write the rate as a number, such as 12"
    : !whole(n.invoice) || !whole(n.credit) || (n.last && !whole(n.last)) ? "Write invoice numbers with digits only" : null
  problem.value = bad ? new Error(bad) : null
  if (bad) return
  // Numbers go along only when they were changed, because new invoices may have used some since this page opened.
  send.mutate({ method: "PUT", path: "/invoice-settings", body: {
    settings: { ...s.value, rate_bps: Math.round(Number(rate.value) * 100), last_number: n.last ? Number(n.last) : null },
    ...(Number(n.invoice) !== props.found.next_invoice && { next_invoice: Number(n.invoice) }),
    ...(Number(n.credit) !== props.found.next_credit_note && { next_credit_note: Number(n.credit) }),
  } })
}
const check = "flex items-start gap-2"
const box = "mt-1 size-4 accent-brand"
const group = "card space-y-4 p-4"
</script>

<template>
  <form @submit.prevent="save">
    <fieldset :disabled="!mayEdit" class="space-y-5">
      <p v-if="!mayEdit" class="text-soft">Only the owner can change these settings.</p>
      <section :class="group">
        <h2 class="font-semibold">Your business</h2>
        <div class="grid gap-4 md:grid-cols-2">
          <Field v-for="r in business" :key="r.name" v-slot="{ id }" :label="r.label" :hint="r.hint"><input :id="id" v-model="s[r.name]" class="field"></Field>
        </div>
        <Field v-slot="{ id }" label="Registered address"><textarea :id="id" v-model="s.address" rows="3" class="field" /></Field>
      </section>
      <section :class="group">
        <h2 class="font-semibold">Tax</h2>
        <label :class="check"><input v-model="s.registered" type="checkbox" :class="box"> The shop is registered for {{ s.tax_name || "this tax" }}</label>
        <p v-if="s.registered" class="text-soft">Your prices already include it. Invoices show how much of each total is {{ s.tax_name }}.</p>
        <div class="grid gap-4 md:grid-cols-2">
          <Field v-slot="{ id }" label="Name of the tax"><input :id="id" v-model="s.tax_name" class="field"></Field>
          <Field v-slot="{ id }" label="Rate (%)"><input :id="id" v-model="rate" class="field" inputmode="decimal"></Field>
        </div>
      </section>
      <section :class="group">
        <h2 class="font-semibold">Issuing</h2>
        <Field v-slot="{ id }" label="Make the invoice">
          <select :id="id" v-model="s.issue_on" class="field md:w-1/2">
            <option value="confirmed">When the order is confirmed</option>
            <option value="shipped">When the order ships</option>
            <option value="by_hand">Only when staff press the button</option>
          </select>
        </Field>
        <label :class="check"><input v-model="s.vendor_items" type="checkbox" :class="box"> Also invoice items that belong to other vendors on the store</label>
        <div class="grid gap-4 md:grid-cols-3">
          <Field v-slot="{ id }" label="Before the number (optional)"><input :id="id" v-model="s.prefix" class="field"></Field>
          <Field v-slot="{ id }" label="Next invoice number"><input :id="id" v-model="numbers.invoice" class="field" inputmode="numeric"></Field>
          <Field v-slot="{ id }" label="Last approved number (optional)" hint="Invoices stop after this one."><input :id="id" v-model="numbers.last" class="field" inputmode="numeric"></Field>
          <Field v-slot="{ id }" label="Before credit note numbers"><input :id="id" v-model="s.credit_note_prefix" class="field"></Field>
          <Field v-slot="{ id }" label="Next credit note number"><input :id="id" v-model="numbers.credit" class="field" inputmode="numeric"></Field>
        </div>
      </section>
      <section :class="group">
        <h2 class="font-semibold">Wording</h2>
        <div class="grid gap-4 md:grid-cols-2">
          <Field v-for="r in wording" :key="r.name" v-slot="{ id }" :label="r.label" :hint="r.hint"><input :id="id" v-model="s[r.name]" class="field"></Field>
        </div>
        <Field v-slot="{ id }" label="Permit details, printed at the bottom"><textarea :id="id" v-model="s.permit" rows="3" class="field" /></Field>
      </section>
      <section :class="group">
        <label :class="check"><input v-model="s.enabled" type="checkbox" :class="box"> Turn invoices on</label>
        <p v-if="found.permit_needed" class="text-soft">{{ found.permit_needed }}</p>
        <Problem :error="problem ?? send.error" />
        <div class="flex flex-wrap items-center gap-3">
          <button class="btn" :disabled="send.isPending">Save</button>
          <a class="btn-quiet" target="_blank" rel="noreferrer" href="/admin/invoice-sample">See a sample</a>
          <p v-if="send.isSuccess" role="status">Saved. The sample shows it now.</p>
        </div>
      </section>
    </fieldset>
  </form>
</template>
