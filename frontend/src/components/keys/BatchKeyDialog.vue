<template>
    <div class="prefix-mask" :class="`theme-${settings.themeMode}`" @mousedown.self.prevent @click.stop>
      <div ref="dialog" class="prefix-dialog" :class="{ checked: rows || report }" role="dialog" aria-modal="true" aria-labelledby="prefix-title" tabindex="-1"
        @keydown.stop="onKeydown">
        <header>
          <h2 id="prefix-title">{{ title }}</h2>
          <button type="button" class="close" :aria-label="t('keyEditor.close')" :disabled="busy" @click="close">×</button>
        </header>
        <p class="target">{{ name }} · DB {{ db }} · {{ t('keyTree.selectedCount', { n: showResults ? keys.length : checkKeys.length }) }}</p>
        <p v-if="action === 'ttl' && (rows || report)"><strong>{{ t('batchKeys.targetTTL', { ttl: targetTTL }) }}</strong></p>
        <div v-if="progress" class="execution-progress">
          <strong role="status">{{ t('prefixResult.progress', progress) }}</strong>
          <progress :value="progress.done" :max="progress.total" />
          <p>{{ t('prefixResult.stopHint') }}</p>
          <footer>
            <button type="button" :disabled="stopping || progress.submitted === progress.total" @click="stop">
              {{ t(stopping ? 'prefixResult.stopping' : 'prefixResult.stop') }}
            </button>
          </footer>
        </div>
        <BatchResults v-else-if="showResults" :rename="rename" :rows="report" :checking="checking" :can-recheck="current && !invalidated"
          :error="message" @close="close" @recheck="check" />
        <template v-else>
        <template v-if="rename">
        <div v-if="!report" class="modes">
          <button v-for="item in ['replace', 'add']" :key="item" type="button" :aria-pressed="mode === item"
            :disabled="locked" @click="switchMode(item)">{{ t(`keyTree.prefix_${item}`) }}</button>
        </div>
        <p v-else>{{ t('prefixResult.reviewHint') }}</p>
        <div class="fields">
          <label v-if="mode === 'replace'">{{ t('keyTree.prefixFrom') }}
            <input ref="oldInput" v-model="original" :disabled="locked || !!report" placeholder="user:" spellcheck="false" autocapitalize="off" autocorrect="off" />
          </label>
          <label>{{ t('keyTree.prefixTo') }}
            <input ref="newInput" v-model="prefix" :disabled="locked || !!report" placeholder="v2:" spellcheck="false" autocapitalize="off" autocorrect="off" />
          </label>
        </div>
        <p v-if="mode === 'add'">{{ t('keyTree.prefixAddHint') }}</p>
        <p v-else>{{ t('keyTree.prefixReplaceHint') }}</p>
        <div v-if="!rows" class="preview">
          <strong>{{ t('keyTree.prefixPreview', { matched: matches.length, total: keys.length }) }}</strong>
          <div v-for="key in matches.slice(0, 5)" :key="key" class="example">
            <code :title="key">{{ key }}</code><span aria-hidden="true">→</span>
            <code v-if="valid" :title="destination(key)"><b>{{ prefix }}</b>{{ key.slice(from.length) }}</code>
            <span v-else>—</span>
          </div>
          <p v-if="matches.length > 5">{{ t('keyTree.prefixMore', { n: matches.length - 5 }) }}</p>
        </div>
        </template>
        <template v-else>
          <p v-if="report">{{ t('batchKeys.reviewHint') }}</p>
          <p v-if="!rows">{{ t('batchKeys.checkHint') }}</p>
          <p v-if="action === 'delete'" class="error">{{ t('batchKeys.warning') }}</p>
          <TTLEditor v-if="action === 'ttl' && !report" v-show="!rows" batch :initial-seconds="3600" :disabled="locked || checking"
            :save="checkTTL" @close="close" />
        </template>
        <section v-if="rows" class="report">
          <strong role="status">{{ rename ? t('keyTree.prefixSummary', summary) : t('batchKeys.summary', { ...summary, skipped: summary.total - summary.ready }) }}</strong>
          <label class="only-issues"><input v-model="issuesOnly" type="checkbox" />{{ t('keyTree.prefixOnlyIssues') }}</label>
          <div class="table-wrap" :key="`${issuesOnly}:${page}`">
            <table>
              <thead><tr><th>{{ rename ? t('keyTree.prefixSource') : 'Key' }}</th><th>{{ t(rename ? 'keyTree.prefixTarget' : 'batchKeys.currentTTL') }}</th><th>{{ t('keyTree.prefixState') }}</th></tr></thead>
              <tbody>
                <tr v-for="row in pageRows" :key="row.key">
                  <td><code :title="row.key">{{ row.key }}</code></td>
                  <td v-if="rename"><code :title="row.target">{{ row.target || '—' }}</code></td>
                  <td v-else>{{ displayTTL(row.ttl) }}</td>
                  <td :class="row.status === 'ready' ? 'ready' : 'error'">{{ t(row.status === 'persistent' ? 'batchKeys.persistent' : `keyTree.prefixStatus.${row.status}`) }}</td>
                </tr>
                <tr v-if="!pageRows.length"><td colspan="3">{{ t('keyTree.prefixNoIssues') }}</td></tr>
              </tbody>
            </table>
          </div>
          <div v-if="pages > 1" class="pager">
            <button type="button" :disabled="page === 0" @click="page--">{{ t('keyTree.prefixPrev') }}</button>
            {{ page + 1 }} / {{ pages }}
            <button type="button" :disabled="page + 1 === pages" @click="page++">{{ t('keyTree.prefixNext') }}</button>
          </div>
        </section>
        <p v-if="message" class="error" role="alert">{{ message }}</p>
        <p v-else-if="rows && !rename">{{ t(readyKeys.length ? 'batchKeys.ready' : 'batchKeys.none') }}</p>
        <p v-else-if="rows">{{ t(readyKeys.length ? 'keyTree.prefixReady' : 'keyTree.prefixNone') }}</p>
        <p v-else-if="rename">{{ t('keyTree.prefixSkip') }}</p>
        <footer v-if="action !== 'ttl' || rows || report">
          <button type="button" :disabled="busy" @click="report ? resetPreview() : close()">{{ t(report ? 'prefixResult.back' : 'keyTree.cancelSelection') }}</button>
          <button v-if="action === 'ttl' && !report" type="button" :disabled="locked" @click="resetPreview">{{ t('batchKeys.editTTL') }}</button>
          <button type="button" class="check" :class="{ submit: !rows || !readyKeys.length }" :disabled="locked || checking || !valid" @click="check">
            {{ t(checking ? 'keyTree.prefixChecking' : 'keyTree.prefixCheck') }}
          </button>
          <button v-if="rows" type="button" class="submit execute" :class="{ danger: action === 'delete' }" :disabled="locked || !readyKeys.length" @click="apply">
            {{ busy ? t('keyTree.prefixBusy') : t(action === 'delete' ? 'batchKeys.runDelete' : 'keyTree.prefixRun', { n: readyKeys.length }) }}
          </button>
        </footer>
        </template>
      </div>
    </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from '../../i18n/index.js'
import { useSettingsStore } from '../../stores/settings.js'
import { useConnectionsStore } from '../../stores/connections.js'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { commonKeyPrefix, prefixCandidates, validPrefixRows } from '../../utils/keyPrefix.js'
import { previewRenamePrefix, previewBatchKeys } from '../../api/wails.js'
import { mergeBatchOutcomes, planBatchKeys } from '../../utils/batchExecution.js'
import { resolveTTL } from '../../utils/ttl.js'
import TTLEditor from '../common/TTLEditor.vue'
import BatchResults from './BatchResults.vue'
import { registerEscapeHandler } from '../../utils/shortcuts.js'
import { trapDialogTab } from '../../utils/keyboard.js'
import { confirmation } from '../../utils/confirm.js'

const { action } = defineProps({ action: { type: String, required: true } })
const rename = action === 'rename'
const ttl = shallowRef(null)
const emit = defineEmits(['close'])
const { t } = useI18n()
const settings = useSettingsStore()
const connections = useConnectionsStore()
const workspace = useWorkspaceStore()
const { activeConnID: id, currentDB: db, _requestEpoch: epoch } = workspace
const keys = [...workspace.selectedKeys]
const profile = computed(() => connections.connections.find(c => c.id === id))
const { name = id, environment, updated_at: version } = profile.value || {}
const original = ref(rename ? commonKeyPrefix(keys) : '')
const mode = ref(original.value ? 'replace' : 'add')
const prefix = ref('')
const oldInput = ref(null)
const newInput = ref(null)
const busy = ref(false)
const checking = ref(false)
const rows = shallowRef(null)
const report = shallowRef(null)
const retryTicket = ref(null)
const dialog = ref(null)
const progress = shallowRef(null)
const stopping = ref(false)
let controller
const showResults = computed(() => !!report.value && !rows.value)
const title = computed(() => {
  if (rename) return t(showResults.value ? 'prefixResult.title' : 'keyTree.batchRenameTitle')
  const name = t(`batchKeys.${action}`)
  return showResults.value ? t('batchKeys.results', { name }) : name
})
const displayTTL = seconds => seconds === -2 ? '—' : seconds === -1 ? t('keyEditor.permanent') : `${seconds} s`
const targetTTL = computed(() => ttl.value?.mode === 'at' ? ttl.value.localTime.replace('T', ' ') : displayTTL(ttl.value))
const checkKeys = computed(() => report.value ? report.value.filter(r => r.status === 'failed').map(r => r.key) : keys)
const readyKeys = computed(() => (rows.value || []).filter(row => row.status === 'ready').map(row => row.key))
const summary = computed(() => {
  const counts = { total: checkKeys.value.length, ready: 0, missing: 0, conflict: 0, other: 0 }
  for (const row of rows.value || []) {
    if (['ready', 'missing', 'conflict'].includes(row.status)) counts[row.status]++
    else counts.other++
  }
  return counts
})
const issuesOnly = ref(false)
const page = ref(0)
const pageSize = 20
const filtered = computed(() => issuesOnly.value ? (rows.value || []).filter(row => row.status !== 'ready') : rows.value || [])
const pages = computed(() => Math.ceil(filtered.value.length / pageSize))
const pageRows = computed(() => filtered.value.slice(page.value * pageSize, (page.value + 1) * pageSize))
watch(issuesOnly, () => { page.value = 0 })
const error = ref('')
const invalidated = ref(false)
const locked = computed(() => invalidated.value || busy.value)
const from = computed(() => mode.value === 'add' ? '' : original.value)
const matches = computed(() => prefixCandidates(checkKeys.value, mode.value, from.value))
const valid = computed(() => !rename || (!!prefix.value.trim() && from.value !== prefix.value && matches.value.length > 0))
const message = computed(() => {
  if (invalidated.value && !busy.value) return t('keyTree.prefixChanged')
  if (error.value) return error.value
  if (showResults.value || !rename) return ''
  if (mode.value === 'replace' && !from.value.trim()) return t('keyTree.prefixMissing')
  if (!matches.value.length) return t('keyTree.prefixUnmatched')
  if (prefix.value && !prefix.value.trim()) return t('keyTree.batchRenameInvalid')
  if (prefix.value && prefix.value === from.value) return t('keyTree.batchRenameSame')
  return ''
})
const destination = key => prefix.value + key.slice(from.value.length)
const current = computed(() => report.value ? workspace.canRecheckBatch(retryTicket.value) :
  connections.isConnected(id) && !!profile.value && profile.value.updated_at === version &&
  workspace.selectionMode && workspace._canWriteSelection(keys, id, db, epoch, environment))
let generation = 0
function resetPreview() {
  generation++
  rows.value = null
  checking.value = false
  error.value = ''
  page.value = 0
  issuesOnly.value = false
}
watch([current, busy], ([ok, running]) => {
  // Successful writes clear the original selection as part of refreshing the tree.
  if (!ok && !running && (!report.value || retryTicket.value != null)) { invalidated.value = true; resetPreview() }
}, { immediate: true })
watch([mode, original, prefix], resetPreview, { flush: 'sync' })

async function checkTTL(input) {
  if (locked.value || checking.value || rows.value) return { cancelled: true }
  ttl.value = input
  await check()
  // Keep the original inputs mounted so users can go back and edit them.
  return { cancelled: true }
}

async function check() {
  if (locked.value || !current.value || checking.value || !valid.value || confirmation.value) return
  resetPreview()
  if (action === 'ttl' && resolveTTL(ttl.value) === null) {
    error.value = t('batchKeys.invalid_ttl')
    return
  }
  const request = generation
  checking.value = true
  try {
    const sources = checkKeys.value
    const result = rename ? await previewRenamePrefix(id, sources, from.value, prefix.value, mode.value, db, version || '') :
      await previewBatchKeys(id, sources, db, version || '')
    if (request !== generation || !current.value) return
    if (result?.code === 'target_changed') { invalidated.value = true; return }
    const plan = rename ? (validPrefixRows(result?.rows, sources, from.value, prefix.value) && result.rows) :
      planBatchKeys(result?.rows, sources, action === 'ttl' && ttl.value === -1)
    if (result?.code || !plan) {
      const invalid = result?.code === 'invalid'
      error.value = rename ? t(invalid ? 'keyTree.prefixLimit' : 'keyTree.prefixCheckFailed') : t(invalid ? 'batchKeys.limit' : 'batchKeys.failed')
      return
    }
    rows.value = plan
    if (!rename) nextTick(() => dialog.value?.focus())
  } catch {
    if (request === generation) error.value = t(rename ? 'keyTree.prefixCheckFailed' : 'batchKeys.failed')
  } finally {
    if (request === generation) checking.value = false
  }
}

function switchMode(item) {
  mode.value = item
  nextTick(() => (item === 'replace' && !original.value ? oldInput : newInput).value?.focus())
}
function close() {
  if (!busy.value && !confirmation.value) emit('close')
}
let disposeEscape
onMounted(() => {
  // Escape can dismiss the native date picker; never dismiss the batch or an underlying overlay.
  disposeEscape = registerEscapeHandler(() => {})
  if (rename) newInput.value?.focus()
  if (action === 'delete') dialog.value?.querySelector('.check')?.focus()
})
onBeforeUnmount(() => {
  generation++
  controller?.abort()
  workspace.releaseBatchReport(retryTicket.value)
  disposeEscape?.()
})
function stop() {
  stopping.value = true
  controller?.abort()
}
function onKeydown(event) {
  if (event.isComposing) return
  if (rename && event.key === 'Enter' && event.target.tagName === 'INPUT') {
    event.preventDefault()
    if (event.target === oldInput.value) newInput.value?.focus()
    else event.currentTarget.querySelector('button.check:enabled')?.focus()
  }
  if (event.key === 'Tab') trapDialogTab(event)
  if ((event.metaKey || event.ctrlKey) && ['r', 'w', 'q'].includes(event.key.toLowerCase())) event.preventDefault()
}
async function apply(event) {
  // A fast preview can move Execute underneath the second click of a double-click.
  if (event.detail > 1 || locked.value || checking.value || !current.value || !valid.value || !readyKeys.value.length || confirmation.value) return
  busy.value = true
  error.value = ''
  const plan = rows.value
  controller = new AbortController()
  stopping.value = false
  try {
    const controls = {
      retryTicket: retryTicket.value,
      isActive: () => current.value && !invalidated.value,
      signal: controller.signal,
      onProgress: state => { progress.value = state },
    }
    const approved = readyKeys.value
    let result
    if (rename) result = await workspace.batchRenameSelectedPrefix(from.value, prefix.value, mode.value, approved, controls)
    else if (action === 'ttl') result = await workspace.batchSetTTLSelected(ttl.value, approved, controls)
    else if (action === 'delete') result = await workspace.batchDeleteSelected(approved, controls)
    if (result?.cancelled) return
    if (result?.outcomes) {
      report.value = mergeBatchOutcomes(report.value, plan, result.outcomes)
      retryTicket.value = result.retryTicket ?? null
      resetPreview()
      if (result.stale || result.code === 'target_changed') invalidated.value = true
    } else {
      resetPreview()
      error.value = result?.code === 'invalid_ttl' ? t('batchKeys.invalid_ttl') : result?.message || t(rename ? 'keyTree.batchRenameFailed' : 'keyEditor.saveFailed')
    }
  } finally {
    progress.value = null
    busy.value = false
    nextTick(() => dialog.value?.focus())
  }
}
</script>

<style scoped>
.prefix-mask { position: fixed; inset: 0; z-index: 12000; display: grid; place-items: center; background: var(--ui-scrim); }
.prefix-dialog {
  width: min(540px, 94vw); max-height: 88vh; overflow: auto; padding: 20px 22px; font-size: 13px;
  color: var(--surface-text); background: var(--surface-raised); border: 1px solid var(--surface-border);
  border-radius: var(--radius-lg); box-shadow: var(--surface-dialog-shadow);
}
header, footer, .fields, .modes { display: flex; align-items: center; gap: 12px; }
header { justify-content: space-between; }
h2 { font-size: 16px; }
p { margin: 8px 0 0; color: var(--ui-secondary); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.target { margin-top: 2px; }
.ttl-form { width: 100%; margin-top: 12px; padding: 0; }
.modes { gap: 3px; margin: 17px 0; padding: 3px; border-radius: 8px; background: var(--surface-inset); }
button { background: transparent; border: 1px solid transparent; border-radius: 6px; padding: 7px 14px; color: inherit; font-size: inherit; cursor: pointer; }
button:hover:enabled { background: var(--ui-hover); }
button:disabled { opacity: .55; cursor: not-allowed; }
button.close { padding: 0; width: 28px; height: 28px; font-size: 20px; color: var(--surface-muted); }
.modes button { flex: 1; color: var(--ui-secondary); }
.modes button[aria-pressed=true] { color: var(--ui-accent); background: var(--surface-raised); font-weight: 600; box-shadow: var(--surface-panel-shadow); }
label { display: grid; gap: 7px; flex: 1; min-width: 0; font-weight: 500; }
input { min-width: 0; padding: 9px 10px; background: var(--ui-input); border: 1px solid var(--ui-rule); border-radius: 6px; color: inherit; font: 13px var(--ui-code); }
input:focus { outline: none; border-color: var(--ui-accent); box-shadow: var(--ui-focus); }
.preview { margin: 16px 0 10px; padding: 12px; border-radius: 8px; background: var(--surface-chrome); border: 1px solid var(--surface-divider); font-size: 12px; }
.prefix-dialog.checked { width: min(710px, 94vw); }
.execution-progress { margin-top: 20px; }
.execution-progress progress { display: block; margin: 10px 0; width: 100%; accent-color: var(--ui-accent-solid); }
.report { margin-top: 15px; font-size: 12px; }
.only-issues, .pager { display: flex; align-items: center; gap: 6px; margin: 8px 0; }
.only-issues { width: fit-content; cursor: pointer; }
.only-issues input { padding: 0; accent-color: var(--ui-accent-solid); }
.table-wrap { max-height: 30vh; overflow: auto; border: 1px solid var(--surface-border); border-radius: 7px; }
table { width: 100%; table-layout: fixed; border-spacing: 0; }
th, td { text-align: left; padding: 8px 10px; overflow-wrap: anywhere; }
th { position: sticky; top: 0; background: var(--surface-chrome); color: var(--ui-secondary); }
th:last-child { width: 25%; }
td { border-top: 1px solid var(--surface-divider); }
td code { display: block; }
.ready { color: var(--ui-accent); }
.pager { justify-content: flex-end; }
.pager button { padding: 3px 7px; color: var(--ui-accent); }
.example { display: grid; grid-template-columns: 1fr 16px 1fr; gap: 10px; align-items: center; margin-top: 9px; }
code { overflow: hidden; text-overflow: ellipsis; white-space: pre; font-family: var(--ui-code); user-select: text; }
b { color: var(--ui-accent); }
.error { color: var(--ui-danger); }
footer { justify-content: flex-end; margin-top: 18px; gap: 8px; flex-wrap: wrap; }
footer button { border-color: var(--ui-rule); }
.submit { background: var(--ui-accent-solid); color: white; border-color: transparent; }
.submit:hover:enabled { background: var(--ui-accent-hover); }
.submit.danger, .submit.danger:hover:enabled { background: #b91c1c; }
</style>
