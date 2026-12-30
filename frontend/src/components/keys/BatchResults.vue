<template>
  <section class="results">
    <div class="filters" :aria-label="t('prefixResult.filter')" role="group">
      <button v-for="status in ['all', ...batchStatuses]" :key="status" type="button"
        :aria-pressed="filter === status" :disabled="!counts[status]" @click="filter = status">
        {{ t(`prefixResult.${status}`) }} {{ counts[status] }}
      </button>
    </div>
    <div :key="`${filter}:${page}`" class="scroll">
      <table>
        <thead><tr>
          <th>{{ rename ? t('keyTree.prefixSource') : 'Key' }}</th><th v-if="rename">{{ t('keyTree.prefixTarget') }}</th>
          <th>{{ t('prefixResult.status') }}</th><th>{{ t('prefixResult.reason') }}</th>
        </tr></thead>
        <tbody>
          <tr v-for="row in visible" :key="row.key">
            <td><code :title="row.key">{{ row.key }}</code></td>
            <td v-if="rename"><code :title="row.target">{{ row.target || '—' }}</code></td>
            <td :class="row.status">{{ t(`prefixResult.${row.status}`) }}</td>
            <td>{{ reason(row) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="pages > 1" class="pages">
      <button type="button" :disabled="page === 0" @click="page--">{{ t('keyTree.prefixPrev') }}</button>
      {{ page + 1 }} / {{ pages }}
      <button type="button" :disabled="page + 1 === pages" @click="page++">{{ t('keyTree.prefixNext') }}</button>
    </div>
    <p v-if="counts.unknown" role="alert">{{ t('reliability.outcomeUnknown') }}</p>
    <p v-else-if="counts.unexecuted">{{ t('prefixResult.noRollback') }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="copyStatus" role="status">{{ copyStatus }}</p>
    <footer>
      <button v-if="counts.failed" type="button" @click="copyFailures">{{ t('reliability.copyFailures') }}</button>
      <button v-if="counts.failed && !counts.unknown" type="button" :disabled="!canRecheck || checking" @click="$emit('recheck')">
        {{ t(checking ? 'keyTree.prefixChecking' : 'prefixResult.recheck') }}
      </button>
      <button class="done" type="button" @click="$emit('close')">{{ t('prefixResult.done') }}</button>
    </footer>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from '../../i18n/index.js'
import { copyToClipboard } from '../../utils/clipboard.js'
import { batchStatuses } from '../../utils/batchExecution.js'

const props = defineProps({
  rows: { type: Array, required: true },
  rename: Boolean,
  canRecheck: Boolean,
  checking: Boolean,
  error: String,
})
defineEmits(['recheck', 'close'])
const { t } = useI18n()
const filter = ref('all')
const page = ref(0)
const pageSize = 20
const copyStatus = ref('')
const counts = computed(() => {
  const result = Object.fromEntries(batchStatuses.map(status => [status, 0]))
  for (const row of props.rows) result[row.status]++
  return { ...result, all: props.rows.length }
})
const filtered = computed(() => filter.value === 'all' ? props.rows : props.rows.filter(row => row.status === filter.value))
const pages = computed(() => Math.ceil(filtered.value.length / pageSize))
const visible = computed(() => filtered.value.slice(page.value * pageSize, (page.value + 1) * pageSize))
watch(filter, () => { page.value = 0 })
function reason(row) {
  if (row.status === 'success') return '—'
  if (row.status === 'unknown') return t('prefixResult.verify')
  if (['persistent', 'missing_or_persistent', 'invalid_ttl'].includes(row.code)) return t(`batchKeys.${row.code}`)
  if (['conflict', 'missing', 'unmatched', 'cross_slot'].includes(row.code)) return t(`keyTree.prefixStatus.${row.code}`)
  const code = ['permission_denied', 'unsupported', 'cluster_redirect', 'invalid', 'stopped', 'interrupted', 'target_changed'].includes(row.code)
    ? row.code : 'rejected'
  return t(`prefixResult.${code}`)
}
async function copyFailures() {
  const failures = props.rows.filter(row => row.status === 'failed').map(row => ({
    key: row.key, target: row.target, code: row.code, reason: reason(row),
  }))
  const ok = await copyToClipboard(JSON.stringify(failures, null, 2))
  copyStatus.value = t(ok ? 'keyEditor.copied' : 'keyTree.copyFailed')
}
</script>

<style scoped>
.results { font-size: 12px; }
.filters, footer, .pages { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.filters { margin: 16px 0 10px; }
button { border: 1px solid var(--ui-rule); background: transparent; padding: 6px 9px; color: inherit; border-radius: 6px; font-size: inherit; cursor: pointer; }
button:hover:enabled { background: var(--ui-hover); }
button:disabled { opacity: .55; cursor: not-allowed; }
.filters button { border-color: transparent; font-variant-numeric: tabular-nums; }
.filters [aria-pressed=true] { color: var(--ui-accent); background: var(--ui-selected); font-weight: 600; }
.scroll { max-height: 44vh; overflow: auto; border: 1px solid var(--surface-border); border-radius: 7px; }
table { width: 100%; table-layout: fixed; border-spacing: 0; }
th, td { padding: 9px; text-align: left; overflow-wrap: anywhere; }
th { position: sticky; top: 0; background: var(--surface-chrome); color: var(--ui-secondary); }
th:nth-last-child(2) { width: 15%; }
th:last-child { width: 26%; }
td { border-top: 1px solid var(--surface-divider); }
code { display: block; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; font-family: var(--ui-code); }
.success { color: var(--ui-accent); }
.failed, .unknown, [role=alert] { color: var(--ui-danger); }
.skipped, .unexecuted, p { color: var(--ui-secondary); }
p, .pages { margin-top: 9px; line-height: 1.6; }
.pages { justify-content: flex-end; }
footer { margin-top: 18px; }
.done { margin-left: auto; padding: 7px 20px; background: var(--ui-accent-solid); color: white; border: 0; }
.done:hover:enabled { background: var(--ui-accent-hover); }
</style>
