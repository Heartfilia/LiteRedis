<template>
  <section class="value-search" :aria-label="t('keyTree.valueSearch')">
    <header>
      <strong>{{ t('keyTree.valueSearch') }}</strong>
      <button type="button" class="back" @click="emit('close')">{{ text.back }}</button>
    </header>
    <form autocomplete="off" @submit.prevent="start">
      <div class="query">
        <input ref="queryInput" v-model="query" type="text" :aria-label="text.query" :placeholder="text.query"
          spellcheck="false" autocorrect="off" autocapitalize="off" :disabled="running" />
        <button v-if="running" type="button" class="stop" @click="stop">{{ text.stop }}</button>
        <button v-else class="start" type="submit" :disabled="!canSearch">{{ text.start }}</button>
      </div>
      <div class="scope">
        <input v-model="prefix" type="text" :aria-label="text.prefix" :placeholder="text.prefix" :disabled="running"
          spellcheck="false" autocorrect="off" autocapitalize="off" />
        <select v-model="type" :aria-label="text.type" :disabled="running">
          <option value="">{{ text.all }}</option>
          <option v-for="kind in KEY_TYPES" :key="kind" :value="kind">{{ kind }}</option>
        </select>
      </div>
      <div class="options">
        <label><input v-model="sensitive" type="checkbox" :disabled="running" />{{ text.sensitive }}</label>
        <span>DB {{ store.currentDB }} · {{ text.range(candidates.length) }}</span>
      </div>
      <p class="hint">{{ text.scope }}</p>
      <p class="hint policy" :class="{ warning: production }">{{ text.policy(environmentName, keyLimit, policy.perKeyKiB, budget) }}</p>
      <p v-if="warning" class="warning" role="alert">{{ warning }}</p>
    </form>
    <template v-if="state">
      <div class="summary">
        <div class="status" role="status">
          <span :class="{ warning: problem }">{{ text[state] }}</span>
          <span>{{ rows.length }} / {{ total }}</span>
        </div>
        <progress :value="rows.length" :max="Math.max(1, total)" />
        <div class="meter" :title="text.meter">
          <span>{{ text.read }}</span><span>{{ formatSearchBytes(readBytes) }} / {{ budget }}</span>
        </div>
        <p v-if="running && interval > policy.interval && rows.length < total" class="hint slower">{{ text.slower(interval) }}</p>
        <p v-if="!running && total > rows.length" class="hint remaining">{{ text.unsearched(total - rows.length) }}</p>
        <p v-if="occurrences > hits.length" class="hint occurrence-total">{{ text.matchTotal(hits.length, occurrences) }}</p>
        <div class="filters" role="group" :aria-label="text.results">
          <button type="button" :aria-pressed="!showSkipped" @click="showSkipped = false">{{ text.hits }} {{ hits.length }}</button>
          <button type="button" :aria-pressed="showSkipped" @click="showSkipped = true">{{ text.skips }} {{ skipped.length }}</button>
          <span>{{ text.misses }} {{ rows.length - hits.length - skipped.length }}</span>
        </div>
      </div>
      <div :key="`${showSkipped}:${page}`" class="results">
        <p v-if="!visible.length" class="empty">
          {{ emptyMessage }}
        </p>
        <template v-for="row in visible" :key="row.key">
          <div v-if="showSkipped" class="result skipped">
            <div class="identity"><code :title="row.key">{{ row.key }}</code><small>{{ row.type }}</small></div>
            <span>{{ text.reasons[row.state] }}</span>
          </div>
          <div v-else class="result" :class="{ selected: store.selectedKey === row.key }">
            <button type="button" class="hit" :aria-current="store.selectedKey === row.key ? 'true' : undefined"
              :title="text.open" @click="openKey(row, $event)">
              <span class="identity"><code :title="row.key">{{ row.key }}</code><small>{{ row.type }}</small></span>
              <span class="location">{{ location(row) }}</span>
              <code class="excerpt">{{ row.matches[row.index].before }}<mark>{{ row.matches[row.index].match }}</mark>{{ row.matches[row.index].after }}</code>
            </button>
            <ValueMatchNav :group="row" />
          </div>
        </template>
      </div>
      <footer v-if="pages > 1">
        <button type="button" :disabled="!page" @click="page--">{{ t('keyTree.prefixPrev') }}</button>
        <span>{{ page + 1 }} / {{ pages }}</span>
        <button type="button" :disabled="page + 1 >= pages" @click="page++">{{ t('keyTree.prefixNext') }}</button>
      </footer>
    </template>
    <p v-else class="empty">{{ text.help }}</p>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef, watch } from 'vue'
import { useI18n } from '../../i18n/index.js'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useConnectionsStore } from '../../stores/connections.js'
import { searchLoadedValues, cancelValueSearch } from '../../api/wails.js'
import { KEY_TYPES } from '../../utils/keyFilter.js'
import { formatSearchBytes, matchGroup, runValueSearch, selectedMatch, validValueQuery, valueCandidates, valueLimits } from '../../utils/valueSearch.js'
import ValueMatchNav from '../common/ValueMatchNav.vue'
import { askConfirmation, confirmation, resolveConfirmation } from '../../utils/confirm.js'
import { valueLocationLabel, valueSearchLabels } from '../../i18n/valueSearch.js'

const emit = defineEmits(['close'])
const { t, lang } = useI18n()
const text = computed(() => valueSearchLabels[lang.value])
const store = useWorkspaceStore()
const connections = useConnectionsStore()
const profile = computed(() => connections.connections.find(c => c.id === store.activeConnID))
const environment = computed(() => profile.value?.environment || '')
const environmentName = computed(() => t(`environment.${environment.value || 'unspecified'}`))
const production = computed(() => environment.value === 'production')
const policy = computed(() => valueLimits(environment.value))
const keyLimit = computed(() => policy.value.keys.toLocaleString('en-US'))
const budget = computed(() => formatSearchBytes(policy.value.bytes))
const readBytes = ref(0)
const interval = ref(0)
const queryInput = ref(null)
const query = ref('')
const prefix = ref('')
const type = ref('')
const sensitive = ref(false)
const candidates = computed(() => valueCandidates(store.filteredSessions, prefix.value, type.value))
const rows = shallowRef([])
const total = ref(0)
const state = ref('')
const running = computed(() => state.value === 'running')
const problem = computed(() => !['done', 'running', 'stopped'].includes(state.value))
const page = ref(0)
const showSkipped = ref(false)
const hits = computed(() => rows.value.filter(row => row.state === 'match'))
const occurrences = computed(() => hits.value.reduce((sum, row) => sum + row.count, 0))
const skipped = computed(() => rows.value.filter(row => !['match', 'miss'].includes(row.state)))
const emptyMessage = computed(() => {
  if (showSkipped.value) return text.value.noSkips
  if (running.value) return text.value.waiting
  if (state.value !== 'done') return text.value.partial
  return skipped.value.length ? text.value.checkSkipped : text.value.none
})
const filtered = computed(() => showSkipped.value ? skipped.value : hits.value)
const pages = computed(() => Math.ceil(filtered.value.length / 20))
const visible = computed(() => filtered.value.slice(page.value * 20, page.value * 20 + 20))
const unavailable = computed(() => !profile.value || !connections.isConnected(store.activeConnID) ||
  store.activeConfigInvalidated || !!store._requestTokens.switchDB)
const warning = computed(() => {
  if (unavailable.value) return text.value.target_changed
  if (store.displaySessions.some(session => session.loading)) return text.value.loading
  if (!candidates.value.length) return text.value.empty
  if (candidates.value.length > policy.value.keys) return text.value.limit(keyLimit.value)
  if (query.value && !validValueQuery(query.value)) return text.value.invalid
  return ''
})
const canSearch = computed(() => !running.value && !confirmation.value && !warning.value && validValueQuery(query.value))
let activeID = ''
let pendingPrompt = null

function location(row) {
  return valueLocationLabel(text.value, selectedMatch(row))
}

function stop() {
  if (pendingPrompt && confirmation.value === pendingPrompt) resolveConfirmation(false)
  pendingPrompt = null
  if (!activeID) return
  const id = activeID
  activeID = ''
  state.value = 'stopped'
  void cancelValueSearch(id).catch(() => {})
}

function clear() {
  stop()
  store.valueHit = null
  rows.value = []
  readBytes.value = 0
  interval.value = 0
  state.value = ''
  total.value = 0
  showSkipped.value = false
  page.value = 0
}

function openKey(row, event) {
  if (unavailable.value || !store.filteredKeyNames.has(row.key)) return
  const index = row.index
  void store.selectKey(row.key, {
    pin: event.detail > 1 || event.ctrlKey || event.metaKey,
    valueHit: selectedMatch(row), isCurrentHit: () => !unavailable.value && rows.value.includes(row) && row.index === index,
  })
}

async function start() {
  if (!canSearch.value) return
  const { activeConnID, currentDB, _requestEpoch } = store
  const version = profile.value.updated_at || ''
  const env = environment.value
  const keys = candidates.value
  const confirmed = production.value
  if (confirmed) {
    const message = text.value.risk(profile.value.name || activeConnID, currentDB, keys.length, budget.value, policy.value.perKeyKiB)
    const decision = askConfirmation(message, false, { title: text.value.confirm, acceptLabel: text.value.start })
    const prompt = confirmation.value
    pendingPrompt = prompt
    const accepted = await decision
    if (pendingPrompt !== prompt) return
    pendingPrompt = null
    if (!accepted || !canSearch.value || keys !== candidates.value || env !== environment.value ||
        store._requestEpoch !== _requestEpoch || store.currentDB !== currentDB || store.activeConnID !== activeConnID ||
        (profile.value?.updated_at || '') !== version) return
  }
  clear()
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const request = { id, query: query.value, case_sensitive: sensitive.value, environment: env, confirmed }
  activeID = id
  total.value = keys.length
  state.value = 'running'
  const current = () => activeID === id && !unavailable.value && candidates.value === keys &&
    activeConnID === store.activeConnID && currentDB === store.currentDB && store._requestEpoch === _requestEpoch &&
    environment.value === env && (profile.value?.updated_at || '') === version
  const status = await runValueSearch(keys, {
    current, environment: env,
    send: (batch, offset, total) => searchLoadedValues(activeConnID, currentDB, version, { ...request, keys: batch, offset, total }),
    progress: (batch, bytes, delay) => {
      rows.value = rows.value.concat(batch.map(row => row.state === 'match' ? shallowReactive(matchGroup(row)) : row))
      readBytes.value = bytes
      interval.value = delay
    },
  })
  if (!current()) return
  activeID = ''
  if (status === 'target_changed') clear()
  state.value = status
}

watch(showSkipped, () => { page.value = 0 })
watch([query, sensitive, candidates, unavailable, environment, () => store.keyFilterScope, () => store._requestEpoch,
  () => profile.value?.updated_at], clear, { flush: 'sync' })
onMounted(() => queryInput.value?.focus())
onBeforeUnmount(clear)
</script>

<style scoped>
.value-search {
  flex: 1; display: flex; flex-direction: column; min-height: 0; overflow: auto;
  font-size: 12px; color: var(--surface-text); background: var(--surface-raised);
}
header, .query, .scope, .options, .status, .filters, .identity, footer, label { display: flex; align-items: center; gap: 6px; }
header, .options, .identity, .status, footer { justify-content: space-between; }
header { padding: 10px 10px 6px; }
header strong { font-size: 13px; }
form { display: grid; gap: 8px; padding: 3px 10px 10px; border-bottom: 1px solid var(--surface-divider); }
button, input, select { font: inherit; color: inherit; min-width: 0; }
button { cursor: pointer; border: 0; border-radius: 6px; background: transparent; padding: 5px 7px; color: var(--ui-accent); }
button:disabled { opacity: .5; cursor: not-allowed; }
button:hover:enabled { background: var(--ui-hover); }
input[type=text], select { height: 29px; padding: 0 7px; background: var(--ui-input); border: 1px solid var(--ui-rule); border-radius: 6px; }
input[type=text] { flex: 1; width: 0; }
input[type=text]:focus { outline: none; border-color: var(--ui-accent); box-shadow: var(--ui-focus); }
select { max-width: 48%; }
input[type=checkbox], progress { accent-color: var(--ui-accent-solid); }
button.start { background: var(--ui-accent-solid); color: white; height: 29px; }
button.start:hover:enabled { background: var(--ui-accent-hover); }
.stop, .warning { color: var(--ui-danger); }
.stop { background: var(--ui-danger-bg); }
.options, .hint, .status, .location, .filters span, .skipped span, .empty, footer { font-size: 11px; color: var(--ui-secondary); }
.options, .filters { flex-wrap: wrap; }
.hint, .warning, .empty { line-height: 1.55; overflow-wrap: anywhere; }
.summary { padding: 9px 10px 6px; background: var(--surface-chrome); border-bottom: 1px solid var(--surface-divider); }
.status { font-variant-numeric: tabular-nums; }
.meter { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; font-size: 11px; font-variant-numeric: tabular-nums; }
.policy.warning { color: var(--ui-danger); }
.slower, .remaining, .occurrence-total { margin-bottom: 6px; }
.status span:last-child { flex: none; }
progress { display: block; width: 100%; height: 5px; margin: 7px 0; }
.filters button { padding: 4px 6px; }
.filters [aria-pressed=true], .result.selected { background: var(--ui-selected); color: var(--ui-accent); }
.filters span { margin-left: auto; }
.results { flex: 1; min-height: 90px; overflow: auto; padding: 5px; }
.empty { text-align: center; padding: 24px 15px; }
.result { color: var(--surface-text); border-radius: 6px; border-bottom: 1px solid var(--surface-divider); }
.hit, .skipped { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; text-align: left; padding: 9px 8px; color: inherit; }
.result .match-nav { padding: 0 8px 5px; }
.identity { min-width: 0; }
code { font: 12px var(--ui-code); white-space: pre-wrap; overflow-wrap: anywhere; }
.identity code { white-space: pre; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
small { flex: none; font-size: 10px; color: var(--ui-secondary); text-transform: uppercase; }
.location { overflow-wrap: anywhere; white-space: pre-wrap; }
.excerpt { line-height: 1.5; }
mark { background: #ffe490; color: #412800; border-radius: 2px; }
footer { border-top: 1px solid var(--surface-divider); padding: 5px; }
</style>
