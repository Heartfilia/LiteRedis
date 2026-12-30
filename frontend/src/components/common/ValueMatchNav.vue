<template>
  <div v-if="indices ? size > 1 : group?.count > 1" class="match-nav" role="group" :aria-label="text.navigate">
    <span v-if="indices">{{ group.type === 'stream' ? text.inField : text.inMember }}</span>
    <span v-if="!compact || limited" class="match-count">{{ text.matchCount(group.count) }}<template v-if="limited"> · {{ text.kept(group.matches.length) }}</template></span>
    <div v-if="size > 1" class="steps">
      <button type="button" :title="text.previous" :aria-label="text.previous" :disabled="cursor <= 0" @click="step(-1)">‹</button>
      <span aria-live="polite">{{ cursor + 1 }} / {{ size }}</span>
      <button type="button" :title="text.next" :aria-label="text.next" :disabled="cursor < 0 || cursor + 1 === size" @click="step(1)">›</button>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { selectedMatch } from '../../utils/valueSearch.js'
import { useI18n } from '../../i18n/index.js'
import { valueSearchLabels } from '../../i18n/valueSearch.js'

const props = defineProps({ group: Object, compact: Boolean, indices: Array })
const store = useWorkspaceStore()
const { lang } = useI18n()
const text = computed(() => valueSearchLabels[lang.value])
const size = computed(() => props.indices?.length ?? props.group?.matches.length ?? 0)
const cursor = computed(() => props.indices ? props.indices.indexOf(props.group.index) : props.group.index)
const limited = computed(() => !props.indices && props.group.count > size.value)

// Both panels share the search-local cursor. Browsing snippets never opens
// another key or requests a page. Only update an already selected editor.
function step(delta) {
  const group = props.group
  const next = cursor.value + delta
  if (cursor.value < 0 || next < 0 || next >= size.value) return
  const index = props.indices ? props.indices[next] : next
  group.index = index
  const tab = store.activeKeyTab
  if (tab?.key === group.key && !store.activeConfigInvalidated && !store._requestTokens.switchDB) {
    store.valueHit = { tabID: tab.id, row: selectedMatch(group) }
  }
}
</script>

<style scoped>
.match-nav, .steps { display: flex; align-items: center; gap: 5px; font-size: 11px; color: var(--ui-secondary); font-variant-numeric: tabular-nums; }
.match-nav { flex-wrap: wrap; justify-content: space-between; }
.steps { white-space: nowrap; }
.steps button { width: 24px; height: 22px; padding: 0; border: none; border-radius: 5px; font: 18px/1 system-ui; color: var(--ui-accent); background: transparent; cursor: pointer; }
.steps button:hover:enabled { background: var(--ui-hover); }
.steps button:disabled { opacity: .4; cursor: default; }
</style>
