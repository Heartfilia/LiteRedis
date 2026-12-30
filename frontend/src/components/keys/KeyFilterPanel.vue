<template>
  <div class="list-tools">
    <button type="button" class="value-search-toggle" :aria-pressed="valueSearch" :title="t('keyTree.valueSearch')"
      :disabled="!valueSearch && (store.selectionMode || store.activeConfigInvalidated)"
      @click="toggle('values')">{{ t('keyTree.valueSearch') }}</button>
    <div class="filter-toggle" :class="{ active: open }">
      <button type="button" :aria-expanded="open" :title="text.scope" @click="toggle('filters')">
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true">
          <path d="M1.5 3h13L9.3 8.5v4L6.7 14V8.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
        </svg>
        {{ text.title }}
        <span v-if="store.keyFilter" :title="`${matched}/${coverage.loaded}`">{{ matched }}/{{ coverage.loaded }}</span>
      </button>
      <button v-if="store.keyFilter" type="button" :title="text.clear" :aria-label="text.clear" @click="clear">×</button>
    </div>
    <button type="button" class="refresh-keys" :title="t('keyTree.refreshList')" :aria-label="t('keyTree.refreshList')"
      :aria-busy="refreshing" :disabled="!store.canRefreshKeyList || refreshing || busy || (open && !!parsed.error)" @click="refresh">
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20 10a8 8 0 0 0-13.7-3.6L4 9m0-5v5h5M4 14a8 8 0 0 0 13.7 3.6L20 15m0 5v-5h-5" />
      </svg>
    </button>
  </div>
  <form v-if="open" class="filter-panel" :class="{ dark }" @submit.prevent="apply" @keydown.esc.stop.prevent="closeFilter">
    <div class="hint">{{ text.scope }} · {{ coverage.loaded }}</div>
    <label class="line">
      <span>{{ text.type }}</span>
      <select v-model="draft.type">
        <option value="">{{ text.any }}</option>
        <option v-for="type in KEY_TYPES" :key="type" :value="type">{{ type }}</option>
      </select>
    </label>
    <label class="line">
      <span>TTL</span>
      <select v-model="draft.ttl">
        <option value="">{{ text.any }}</option>
        <option value="persistent">{{ text.persistent }}</option>
        <option value="range">{{ text.expiring }}</option>
      </select>
    </label>
    <div v-for="field in ranges" :key="field" class="line">
      <span>{{ text[field] }}</span>
      <div class="pair">
        <input v-model="draft[field + 'Min']" type="text" inputmode="numeric" :placeholder="text.min" :aria-label="text[field] + ' ' + text.min" />
        <input v-model="draft[field + 'Max']" type="text" inputmode="numeric" :placeholder="text.max" :aria-label="text[field] + ' ' + text.max" />
      </div>
    </div>
    <div class="line">
      <span>{{ text.sort }}</span>
      <div class="pair">
        <select v-model="draft.sort" :aria-label="text.sort">
          <option value="">{{ text.original }}</option>
          <option value="name">Key</option>
          <option value="type">{{ text.type }}</option>
          <option value="ttl">TTL</option>
          <option value="size">{{ text.size }}</option>
          <option value="count">{{ text.count }}</option>
        </select>
        <button type="button" :disabled="!draft.sort" @click="draft.desc = !draft.desc">{{ draft.desc ? text.desc : text.asc }}</button>
      </div>
    </div>
    <div class="hint">{{ text.hint }}</div>
    <div class="hint">{{ text.known }} · {{ text.size }} {{ coverage.size }}/{{ coverage.loaded }} · {{ text.count }} {{ coverage.count }}/{{ coverage.loaded }}</div>
    <button v-if="busy" type="button" @click="cancel">{{ text.cancel }} · {{ progress }}</button>
    <button v-else type="button" :disabled="!coverage.loaded || loading" @click="inspect">{{ text.inspect }} ({{ coverage.loaded }})</button>
    <div v-if="status" role="status" class="hint">{{ text[status] }}</div>
    <div v-if="parsed.error" role="alert" class="error">{{ text[parsed.error] }}</div>
    <div class="actions">
      <button type="button" @click="clear">{{ text.clear }}</button>
      <button type="submit" class="apply" :disabled="busy || !!parsed.error">{{ text.apply }}</button>
    </div>
  </form>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from '../../i18n/index.js'
import { useSettingsStore } from '../../stores/settings.js'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { KEY_TYPES, inspectLoadedKeys, metric, newKeyFilter, parseKeyFilter } from '../../utils/keyFilter.js'

const labels = {
  zh: {
    title: '高级筛选', scope: '仅筛选已加载的 Key，不自动扫描', type: '类型', any: '不限', persistent: '永久',
    expiring: '有过期时间（秒）', ttl: '剩余秒数', size: '内存 (B)', count: '元素数', min: '最小', max: '最大',
    sort: '排序', original: '默认', asc: '升序 ↑', desc: '降序 ↓', clear: '清除筛选', apply: '应用',
    hint: '按内存或元素数筛选、排序时，刷新和翻页会补充当页元数据。范围包含两端，未知值不匹配、排序置后。String 元素数按字节计。树中仅对同目录的 Key 排序。',
    known: '可用', inspect: '补充已加载 Key 的元数据', cancel: '停止后续批次',
    changed: '列表已变化，请重新获取。', failed: '获取元数据失败，请重试。', done: '已更新快照，已排除失效的 Key。',
    number: '请输入有效的非负整数，或留空。', order: '最小值不能大于最大值。',
  },
  en: {
    title: 'Filters', scope: 'Loaded keys only · no automatic scan', type: 'Type', any: 'Any', persistent: 'Persistent',
    expiring: 'Expires (seconds)', ttl: 'Seconds', size: 'RAM (B)', count: 'Items', min: 'Min', max: 'Max',
    sort: 'Sort', original: 'Default', asc: 'Asc ↑', desc: 'Desc ↓', clear: 'Clear filters', apply: 'Apply',
    hint: 'Filtering or sorting by RAM or items loads page metadata on refresh and pagination. Ranges are inclusive. Unknowns do not match and sort last. String items are bytes. Tree sorting is per folder.',
    known: 'Known', inspect: 'Load metadata for loaded keys', cancel: 'Stop after batch',
    changed: 'Keys changed. Please retry.', failed: 'Could not load metadata. Please retry.', done: 'Snapshot updated. Missing keys excluded.',
    number: 'Use non-negative integers or leave blank.', order: 'Minimum must not exceed maximum.',
  },
}
const store = useWorkspaceStore()
const settings = useSettingsStore()
const { t, lang } = useI18n()
const text = computed(() => labels[lang.value])
const dark = computed(() => settings.themeMode === 'dark')
const panel = defineModel('panel', { type: String, required: true })
const open = computed(() => panel.value === 'filters')
const valueSearch = computed(() => panel.value === 'values')
const draft = ref(newKeyFilter())
const ranges = computed(() => draft.value.ttl === 'range' ? ['ttl', 'size', 'count'] : ['size', 'count'])
const parsed = computed(() => parseKeyFilter(draft.value))
const coverage = computed(() => {
  let loaded = 0, size = 0, count = 0
  for (const session of store.displaySessions) {
    for (const key of session.keys) {
      loaded++
      if (metric(key, 'size') != null) size++
      if (metric(key, 'count') != null) count++
    }
  }
  return { loaded, size, count }
})
const matched = computed(() => store.filteredSessions.reduce((sum, session) => sum + session.keys.length, 0))
const refreshing = computed(() => !!store._requestTokens.refreshKeys)
const loading = computed(() => refreshing.value || store.displaySessions.some(session => session.loading))
const busy = ref(false)
const progress = ref('')
const status = ref('')
let controller

function cancel() {
  controller?.abort()
  busy.value = false
  status.value = ''
}
function toggle(name) {
  panel.value = panel.value === name ? '' : name
}
function closeFilter() {
  if (open.value) panel.value = ''
}
function clear() {
  store.applyKeyFilter(null)
  closeFilter()
}
function apply() {
  if (parsed.value.error || busy.value) return
  store.applyKeyFilter(parsed.value.filter)
  closeFilter()
}
function refresh() {
  if (busy.value || refreshing.value || !store.canRefreshKeyList || (open.value && parsed.value.error)) return
  // Use valid edits in an expanded panel without closing it.
  if (open.value) store.applyKeyFilter(parsed.value.filter)
  status.value = ''
  void store.refreshKeyList()
}
async function inspect() {
  if (busy.value || loading.value || !coverage.value.loaded) return
  controller = new AbortController()
  const { signal } = controller
  busy.value = true
  status.value = ''
  progress.value = '0/' + coverage.value.loaded
  try {
    const updated = await inspectLoadedKeys(store, signal, (done, total) => { progress.value = `${done}/${total}` })
    if (!signal.aborted) status.value = updated ? 'done' : 'changed'
  } catch {
    if (!signal.aborted) status.value = 'failed'
  } finally {
    if (!signal.aborted) busy.value = false
  }
}
watch(open, visible => {
  if (visible) draft.value = { ...(store.keyFilter || newKeyFilter()) }
  else cancel()
})
watch(() => store.keyFilterScope, closeFilter)
onBeforeUnmount(cancel)
</script>

<style scoped>
.list-tools, .filter-panel {
  --accent: var(--ui-accent);
  --border: var(--ui-rule);
  --muted: var(--ui-secondary);
  --input: var(--ui-input);
  font-size: 11px;
}
.list-tools { display: flex; align-items: center; gap: 3px; margin-left: auto; min-width: 0; max-width: 100%; }
.list-tools button, .filter-panel button { font: inherit; color: var(--accent); cursor: pointer; background: transparent; }
.list-tools button { display: flex; align-items: center; justify-content: center; gap: 3px; height: 22px; padding: 0 5px; border: 0; border-radius: 6px; white-space: nowrap; }
.list-tools button:enabled:hover:not([aria-pressed=true], [aria-expanded=true]) { background: var(--ui-hover); }
.list-tools button:disabled { opacity: .5; cursor: not-allowed; }
.list-tools .refresh-keys { flex: none; width: 22px; padding: 0; }
@media (prefers-reduced-motion: no-preference) {
  .refresh-keys[aria-busy=true] svg { animation: refresh-keys-spin .85s linear infinite; }
}
@keyframes refresh-keys-spin { to { transform: rotate(360deg); } }
.filter-toggle { display: flex; align-items: center; min-width: 0; border-radius: 6px; }
.filter-toggle button:first-child { min-width: 0; }
.filter-toggle svg, .filter-toggle button + button { flex: none; }
.filter-toggle span { overflow: hidden; text-overflow: ellipsis; }
.list-tools button[aria-pressed=true], .list-tools button[aria-expanded=true], .filter-toggle.active { background: var(--ui-selected); }
.filter-panel { flex: 1 0 100%; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; max-height: 42vh; overflow: auto; padding: 3px 1px; }
.line { display: grid; grid-template-columns: 56px minmax(0, 1fr); align-items: center; }
.pair, .actions { display: flex; gap: 5px; }
.pair > * { flex: 1; }
.actions { justify-content: flex-end; }
.filter-panel input, .filter-panel select, .filter-panel button {
  min-width: 0; padding: 4px 5px; border: 1px solid var(--border); border-radius: 6px; background: var(--input); font-size: 11px;
}
.filter-panel input, .filter-panel select { color: inherit; }
.filter-panel button.apply { color: white; background: var(--ui-accent-solid); border-color: transparent; }
.filter-panel button:disabled { cursor: not-allowed; opacity: .55; }
.hint { color: var(--muted); line-height: 1.45; }
.error { color: #b91c1c; }
.dark .error { color: #fca5a5; }
</style>
