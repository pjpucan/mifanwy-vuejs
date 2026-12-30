<script setup lang="ts">
import { computed } from "vue"
import { money, useApi } from "../lib.ts"

const props = defineProps<{ vendor: { id: string; name: string; commission_bps: number }; currency: string }>()
const found = useApi(`/vendors/${props.vendor.id}/sales`)
const sales = computed(() => found.data?.sales.find((s: any) => s.currency === props.currency))
</script>

<template>
  <tr>
    <td class="font-medium">{{ vendor.name }}</td><td class="text-right">{{ vendor.commission_bps / 100 }}%</td>
    <td class="text-right">{{ money(sales?.sales ?? 0, currency) }}</td><td class="text-right">{{ money(sales?.owed ?? 0, currency) }}</td>
  </tr>
</template>
