<template>
  <svg class="ui-icon" :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="iconPath" />
  </svg>
</template>

<script>
const paths = {
  plus: 'M5 12h14M12 5v14',
  connection: 'M5 3h14q2 0 2 2v4q0 2-2 2H5q-2 0-2-2V5q0-2 2-2Zm0 10h14q2 0 2 2v4q0 2-2 2H5q-2 0-2-2v-4q0-2 2-2ZM7 7h.1M7 17h.1M11 7h6M11 17h6',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  trash: 'M3.5 6.5h17M9 6V3.5h6V6M6 7l1 13q0 1 1 1h8q1 0 1-1l1-13M10 10v7M14 10v7',
  settings: 'M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11M12 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM18 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM10 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  key: 'M21 8.75a5.75 5.75 0 0 1-7.8 5.4L11 16.4H8.5V19H6v2H3v-4l6.8-6.8A5.75 5.75 0 1 1 21 8.75ZM16.5 7.5h.1',
  monitor: 'M2 12h5l3-8 4 16 3-8h5',
  edit: 'M14 5l5 5M4 15 16.5 2.5a1.4 1.4 0 0 1 2 0l3 3a1.4 1.4 0 0 1 0 2L9 20l-6 1Z',
  power: 'M12 3v9M6.4 6.4a8.5 8.5 0 1 0 11.2 0',
  lock: 'M7.5 10V7a4.5 4.5 0 0 1 9 0v3M5 10h14v11H5zM12 14v3',
  memory: 'M5 5h14v14H5ZM9 9h6v6H9ZM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
  console: 'M4 5l7 7-7 7M13 19h7',
  pubsub: 'M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM7.8 7.8a6 6 0 0 0 0 8.4m8.4 0a6 6 0 0 0 0-8.4M5 5a10 10 0 0 0 0 14m14 0a10 10 0 0 0 0-14',
  chevron: 'M9 5l7 7-7 7',
  tree: 'M4 4h5v5H4ZM15 15h5v5h-5ZM6.5 9v6q0 2.5 2.5 2.5h6M15 4h5v5h-5ZM9 6.5h6',
  format: 'M9 3H8a2 2 0 0 0-2 2v4q0 3-3 3 3 0 3 3v4a2 2 0 0 0 2 2h1M15 3h1a2 2 0 0 1 2 2v4q0 3 3 3-3 0-3 3v4a2 2 0 0 1-2 2h-1',
  copy: 'M9 9h11v12H9ZM5 16H3V3h12v2',
}
</script>
<script setup>
import { computed } from 'vue'
const props = defineProps({ name: { type: String, required: true }, size: { type: Number, default: 16 } })
const iconPath = computed(() => paths[props.name])
</script>

<style scoped>
.ui-icon { display: block; flex: none; pointer-events: none; }
</style>
