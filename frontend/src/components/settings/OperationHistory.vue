<template>
  <section class="operation-history" aria-labelledby="operation-history-title">
    <div class="section-title mt" id="operation-history-title">{{ t('operationHistory.title') }}</div>
    <p class="label-hint history-hint">{{ t('operationHistory.hint') }}</p>

    <div class="history-filter setting-item">
      <div class="history-filter-grid">
        <label class="history-field">
          <span class="label-text">{{ t('operationHistory.connection') }}</span>
          <select v-model="filters.connID" class="lang-select">
            <option value="">{{ t('operationHistory.allConnections') }}</option>
            <option v-for="connection in connectionsStore.connections" :key="connection.id" :value="connection.id">
              {{ connection.name || connection.id }}
            </option>
          </select>
        </label>
        <label class="history-field">
          <span class="label-text">{{ t('operationHistory.database') }}</span>
          <select v-model="filters.db" class="lang-select">
            <option value="-1">{{ t('operationHistory.allDatabases') }}</option>
            <option v-for="db in 16" :key="db - 1" :value="String(db - 1)">{{ db - 1 }}</option>
          </select>
        </label>
        <label class="history-field">
          <span class="label-text">{{ t('operationHistory.kind') }}</span>
          <select v-model="filters.kind" class="lang-select">
            <option value="">{{ t('operationHistory.allKinds') }}</option>
            <option v-for="kind in KINDS" :key="kind" :value="kind">{{ t(`operationHistory.kind_${kind}`) }}</option>
          </select>
        </label>
        <label class="history-field">
          <span class="label-text">{{ t('operationHistory.status') }}</span>
          <select v-model="filters.status" class="lang-select">
            <option value="">{{ t('operationHistory.allStatuses') }}</option>
            <option v-for="status in STATUSES" :key="status" :value="status">{{ t(`operationHistory.status_${status}`) }}</option>
          </select>
        </label>
        <label class="history-field">
          <span class="label-text">{{ t('operationHistory.from') }}</span>
          <input v-model="filters.from" type="date" class="history-date" />
        </label>
        <label class="history-field">
          <span class="label-text">{{ t('operationHistory.to') }}</span>
          <input v-model="filters.to" type="date" class="history-date" />
        </label>
      </div>
      <div class="history-filter-actions">
        <button type="button" class="local-api-btn" :disabled="loading" @click="load(true)">
          {{ loading ? t('operationHistory.loading') : t('operationHistory.filter') }}
        </button>
        <button type="button" class="local-api-btn danger" :disabled="loading || !records.length" @click="clearHistory">
          {{ t('operationHistory.clear') }}
        </button>
      </div>
    </div>

    <div class="history-list setting-item" aria-live="polite">
      <div v-if="error" class="history-empty history-error">{{ error }}</div>
      <div v-else-if="loading && !records.length" class="history-empty">{{ t('operationHistory.loading') }}</div>
      <div v-else-if="!records.length" class="history-empty">{{ t('operationHistory.empty') }}</div>
      <template v-else>
        <div class="history-summary">{{ t('operationHistory.summary').replace('{n}', String(total)) }}</div>
        <article v-for="record in records" :key="record.id + record.at" class="history-record">
          <div class="history-record-head">
            <strong>{{ label(`operationHistory.kind_${record.kind}`, record.kind) }}</strong>
            <span :class="['history-status', `status-${record.status}`]">
              {{ label(`operationHistory.status_${record.status}`, record.status) }}
            </span>
            <time :datetime="record.at">{{ formatTime(record.at) }}</time>
          </div>
          <div class="history-record-target">
            {{ record.conn_name || record.conn_id || t('operationHistory.unknownConnection') }} · DB {{ record.db }}
            <template v-if="record.target_conn_id">
              → {{ record.target_conn_name || record.target_conn_id }} · DB {{ record.target_db }}
            </template>
          </div>
          <div class="history-record-counts">
            {{ t('operationHistory.counts', { total: record.total, succeeded: record.succeeded, skipped: record.skipped, failed: record.failed }) }}
            <span v-if="record.code" class="history-code">{{ record.code }}</span>
          </div>
        </article>
        <div class="history-page-actions">
          <button type="button" class="local-api-btn" :disabled="offset === 0 || loading" @click="previousPage">{{ t('operationHistory.previous') }}</button>
          <span>{{ t('operationHistory.page').replace('{page}', String(Math.floor(offset / PAGE_SIZE) + 1)) }}</span>
          <button type="button" class="local-api-btn" :disabled="offset + records.length >= total || loading" @click="nextPage">{{ t('operationHistory.next') }}</button>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup>
import { reactive, ref, onMounted } from 'vue'
import { useI18n } from '../../i18n/index.js'
import { useConnectionsStore } from '../../stores/connections.js'
import { clearOperationRecords, getOperationRecords } from '../../api/wails.js'
import { askConfirmation } from '../../utils/confirm.js'

const { t, lang } = useI18n()
const connectionsStore = useConnectionsStore()
const PAGE_SIZE = 50
const KINDS = ['create', 'set', 'delete', 'rename', 'ttl', 'import', 'copy', 'console', 'publish']
const STATUSES = ['completed', 'partial_success', 'failed', 'outcome_unknown', 'cancelled', 'skipped']
const filters = reactive({ connID: '', db: '-1', kind: '', status: '', from: '', to: '' })
const records = ref([])
const total = ref(0)
const offset = ref(0)
const loading = ref(false)
const error = ref('')

function label(key, fallback) {
  const value = t(key)
  return value === key ? fallback : value
}

function localDayStart(value) {
  if (!value) return ''
  return new Date(`${value}T00:00:00`).toISOString()
}

function localDayEnd(value) {
  if (!value) return ''
  return new Date(`${value}T23:59:59.999`).toISOString()
}

function query() {
  return {
    conn_id: filters.connID,
    db: Number(filters.db),
    kind: filters.kind,
    status: filters.status,
    from: localDayStart(filters.from),
    to: localDayEnd(filters.to),
    limit: PAGE_SIZE,
    offset: offset.value,
  }
}

async function load(resetOffset = false) {
  if (resetOffset) offset.value = 0
  loading.value = true
  error.value = ''
  try {
    const page = await getOperationRecords(query())
    records.value = page?.records || []
    total.value = Number(page?.total || 0)
  } catch (e) {
    records.value = []
    total.value = 0
    error.value = e?.message || String(e)
  } finally {
    loading.value = false
  }
}

async function clearHistory() {
  const confirmed = await askConfirmation(t('operationHistory.clearConfirm'), false, {
    title: t('operationHistory.clearTitle'),
    acceptLabel: t('operationHistory.clear'),
    cancelLabel: t('operationHistory.cancel'),
  })
  if (!confirmed) return
  loading.value = true
  try {
    const result = await clearOperationRecords()
    if (!result?.success) throw new Error(result?.message || t('operationHistory.clearFailed'))
    await load(true)
  } catch (e) {
    error.value = e?.message || String(e)
    loading.value = false
  }
}

function previousPage() {
  if (offset.value < PAGE_SIZE) return
  offset.value -= PAGE_SIZE
  load()
}

function nextPage() {
  if (offset.value + records.value.length >= total.value) return
  offset.value += PAGE_SIZE
  load()
}

function formatTime(value) {
  if (!value) return ''
  try {
    return new Intl.DateTimeFormat(lang.value === 'en' ? 'en-US' : 'zh-CN', {
      dateStyle: 'short', timeStyle: 'medium',
    }).format(new Date(value))
  } catch {
    return value
  }
}

onMounted(() => load(true))
</script>

<style scoped>
.history-hint { margin: 0 0 12px; }
.history-filter { display: block; }
.history-filter-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 14px; }
.history-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.history-field .label-text { font-size: 11px; }
.history-field .lang-select, .history-date { width: 100%; min-width: 0; box-sizing: border-box; }
.history-date { padding: 7px 8px; border: 1px solid #cbd5e1; border-radius: var(--radius-md); background: var(--surface-chrome); color: var(--surface-text); font-size: 13px; }
.history-filter-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
.history-list { display: block; padding: 10px 14px; }
.history-empty { padding: 18px 4px; color: var(--surface-muted); font-size: 12px; text-align: center; }
.history-error { color: #b91c1c; }
.history-summary { color: var(--surface-muted); font-size: 11px; padding: 2px 0 8px; }
.history-record { padding: 9px 0; border-top: 1px solid var(--surface-divider); font-size: 12px; line-height: 1.5; }
.history-record-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.history-record-head time { margin-left: auto; color: var(--surface-muted); font-size: 11px; }
.history-status { padding: 1px 6px; border-radius: 999px; background: #e2e8f0; color: #475569; font-size: 10px; }
.status-completed { background: #dcfce7; color: #166534; }
.status-partial_success { background: #fef3c7; color: #92400e; }
.status-failed, .status-outcome_unknown { background: #fee2e2; color: #991b1b; }
.history-record-target, .history-record-counts { color: var(--surface-muted); overflow-wrap: anywhere; }
.history-code { margin-left: 6px; font-family: ui-monospace, monospace; font-size: 10px; }
.history-page-actions { display: flex; align-items: center; justify-content: center; gap: 12px; padding-top: 10px; color: var(--surface-muted); font-size: 11px; }
@media (max-width: 640px) { .history-filter-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.settings-panel.theme-dark .history-date { border-color: #475569; background: var(--surface-inset); color: var(--surface-text); }
.settings-panel.theme-dark .history-status { background: #334155; color: #cbd5e1; }
.settings-panel.theme-dark .status-completed { background: #14532d; color: #bbf7d0; }
.settings-panel.theme-dark .status-partial_success { background: #78350f; color: #fde68a; }
.settings-panel.theme-dark .status-failed, .settings-panel.theme-dark .status-outcome_unknown { background: #7f1d1d; color: #fecaca; }
</style>
