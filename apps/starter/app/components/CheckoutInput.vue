<script setup lang="ts">
defineProps<{ label: string; name: string; type?: string; autocomplete?: string; optional?: boolean }>()
const id = useId()
</script>

<template>
  <div>
    <label :for="id" class="mb-1.5 block font-medium">{{ label }}{{ optional ? " (optional)" : "" }}</label>
    <input :id="id" :name="name" :type="type ?? 'text'" :autocomplete="autocomplete" class="field" :required="!optional" maxlength="200">
  </div>
</template>
