<template>{{ parts.head }}<mark class="value-mark">{{ parts.match }}</mark>{{ parts.tail }}</template>

<script setup>
defineProps({ parts: { type: Object, required: true } })
</script>
