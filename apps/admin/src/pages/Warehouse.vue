<script setup lang="ts">
/** The admin page of the warehouse add-on. */
import { computed, reactive, ref } from "vue"
import { type PageProps, useApi, useSend } from "../lib.ts"
import { Field, LoadingNote, PageFrame, Problem, Status } from "../ui/index.ts"

defineProps<PageProps>()
const found = useApi("/warehouse")
const send = useSend()
const code = ref("")
const f = reactive({ bin_id: "", sku: "", quantity: "" })
const w = computed(() => found.data)
/** One row for each SKU in a bin, and one for an empty bin. */
const rows = computed(() => w.value.bins.flatMap((b: any) => (b.stock.length ? b.stock : [null]).map((s: any) => ({ bin: b, stock: s }))))
const post = (path: string, body: unknown, onSuccess?: () => void) => send.mutate({ path: `/warehouse${path}`, body }, { onSuccess })
</script>

<template>
  <PageFrame title="Warehouse">
    <LoadingNote :of="found" />
    <Problem :error="send.error" />
    <template v-if="w">
      <section v-if="w.waiting.length" class="card p-4">
        <h2 class="mb-2 font-semibold">Waiting for a pick list</h2>
        <div v-for="o in w.waiting" :key="o.id" class="flex items-center justify-between py-1.5">
          <span>Order #{{ o.number }}, {{ o.units }} {{ o.units === 1 ? "unit" : "units" }}</span>
          <button class="btn-quiet" :disabled="send.isPending" @click="post('/pick-lists', { order_id: o.id })">Make pick list</button>
        </div>
      </section>
      <section class="card">
        <h2 class="border-b border-line px-4 py-3 font-semibold">Pick lists</h2>
        <p v-if="!w.pick_lists.length" class="px-4 py-6 text-soft">None yet. One is made for each confirmed order when the bins have enough.</p>
        <div v-for="list in w.pick_lists" :key="list.id" class="border-b border-line px-4 py-3 last:border-0">
          <div class="mb-1 flex items-center gap-2 font-medium">Order #{{ list.order_number }} <Status :value="list.status" /></div>
          <div v-for="l in list.lines" :key="l.id" class="flex items-center gap-3 py-1">
            <span class="min-w-16 font-semibold">{{ l.bin_code }}</span>
            <span class="grow">{{ l.quantity }} × {{ l.title }} <span class="text-soft">{{ l.sku }}</span></span>
            <Status v-if="l.picked" value="picked" />
            <button v-else-if="list.status === 'open'" class="btn" :disabled="send.isPending" @click="post(`/pick-lines/${l.id}/pick`, {})">Pick</button>
          </div>
        </div>
      </section>
      <form class="card grid items-end gap-3 p-4 sm:grid-cols-4" @submit.prevent="post('/receive', { ...f, quantity: Number(f.quantity) }, () => { f.quantity = '' })">
        <h2 class="font-semibold sm:col-span-4">Receive stock</h2>
        <Field v-slot="{ id: field }" label="Bin">
          <select :id="field" v-model="f.bin_id" class="field">
            <option value="">Choose a bin</option>
            <option v-for="b in w.bins" :key="b.id" :value="b.id">{{ b.code }}</option>
          </select>
        </Field>
        <Field v-slot="{ id: field }" label="SKU"><input :id="field" v-model="f.sku" class="field"></Field>
        <Field v-slot="{ id: field }" label="Quantity"><input :id="field" v-model="f.quantity" class="field" inputmode="numeric"></Field>
        <button class="btn" :disabled="!f.bin_id || !f.sku.trim() || !/^[1-9]\d*$/.test(f.quantity) || send.isPending">Receive</button>
      </form>
      <section class="card overflow-x-auto">
        <form class="flex flex-wrap items-center gap-2 px-4 py-3" @submit.prevent="post('/bins', { code }, () => { code = '' })">
          <h2 class="grow font-semibold">Bins</h2>
          <input v-model="code" aria-label="New bin code" class="field w-40" placeholder="New bin, e.g. A-01">
          <button class="btn-quiet" :disabled="!code.trim() || send.isPending">Add bin</button>
        </form>
        <table v-if="w.bins.length" class="table border-t border-line">
          <thead><tr><th>Bin</th><th>SKU</th><th class="text-right">In bin</th><th class="text-right">Promised to orders</th></tr></thead>
          <tbody>
            <tr v-for="r in rows" :key="r.bin.id + r.stock?.sku"><td class="font-semibold">{{ r.bin.code }}</td><td>{{ r.stock?.sku ?? "Empty" }}</td><td class="text-right">{{ r.stock?.quantity ?? 0 }}</td><td class="text-right">{{ r.stock?.allocated ?? 0 }}</td></tr>
          </tbody>
        </table>
      </section>
    </template>
  </PageFrame>
</template>
