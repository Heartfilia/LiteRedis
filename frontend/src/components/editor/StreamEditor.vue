<template>
  <div class="stream-editor" :class="`theme-${settingsStore.themeMode || 'light'}`">
    <FloatingMessage :message="msg" :success="ok" />
    <MemberLocation :location="location" />
    <div class="toolbar">
      <span class="count">{{ entries.length }} / {{ totalEntries }} {{ t('settings.unitItem') }}</span>
      <button
        v-if="hasMore"
        class="btn-load-more"
        :class="{ loading: valueLoading, 'load-older': location?.status === 'streamPage' }"
        :title="labels.loadOlder" :aria-label="labels.loadOlder"
        :disabled="valueLoading"
        @click="loadMore"
      >
        <span v-if="location?.status === 'streamPage'">{{ labels.loadOlder }}</span>
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M4 6.2 8 10.2l4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M4 9.6 8 13.6l4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>

        </svg>
      </button>
    </div>
    <div ref="streamWrapRef" class="stream-wrap">
      <div v-if="vTopPad" class="v-pad" :style="{ height: vTopPad + 'px' }" aria-hidden="true" />
      <div
        v-for="entry in windowEntries"
        :key="entry.id"
        class="stream-entry"
        :class="{ 'value-hit': mark?.index === entry.index }"
        data-vrow
        :data-vkey="entry.id"
        :data-vindex="entry.index"
      >
        <div class="entry-header">
          <span class="entry-num" @click="openExtractMenu($event, entry.id)" @contextmenu.prevent="openExtractMenu($event, entry.id)">{{ entry.index + 1 }}</span>
          <span class="entry-id">{{ entry.id }}</span>
          <button class="btn-entry-copy" :class="{ copied: copiedEntry === entry.id }" @click="copyEntry(entry)">
            {{ copiedEntry === entry.id ? '✓ ' + t('keyEditor.copied') : t('keyEditor.copy') }}
          </button>
        </div>
        <div class="entry-fields">
          <span v-for="(val, key) in entry.fields" :key="key" class="field-pair">
            <span class="field-key" :title="key"><ValueMark v-if="mark?.index === entry.index && mark.field === key && mark.kind === 'stream_field'" :parts="mark" /><template v-else>{{ key }}</template></span>
            <span class="field-sep">:</span>
            <span class="field-val"><ValueMark v-if="mark?.index === entry.index && mark.field === key && mark.kind === 'stream_value'" :parts="mark" /><template v-else>{{ val }}</template></span>
          </span>
        </div>
      </div>
      <div v-if="vBottomPad" class="v-pad" :style="{ height: vBottomPad + 'px' }" aria-hidden="true" />
    </div>
    <ExtractMenu
      :visible="extractMenu.visible"
      :x="extractMenu.x"
      :y="extractMenu.y"
      :theme="settingsStore.themeMode || 'light'"
      :show-copy="settingsStore.debugMode"
      @open="menuOpen"
      @copy="menuCopy"
      @close="extractMenu.visible = false"
    />
  </div>
</template>

<script setup>
import { ref, reactive, computed, onBeforeUnmount, watch } from 'vue'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useConnectionsStore } from '../../stores/connections.js'
import { useSettingsStore } from '../../stores/settings.js'
import { useI18n } from '../../i18n/index.js'
import { valueSearchLabels } from '../../i18n/valueSearch.js'
import { copyToClipboard } from '../../utils/clipboard.js'
import { createRequestGuard } from '../../utils/requestGuard.js'
import { mergeStreamEntries } from '../../utils/streamPagination.js'
import { useVariableVirtualizer } from '../../utils/virtualList.js'
import { useRowLocation } from './useValueLocation.js'
import MemberLocation from './MemberLocation.vue'
import ValueMark from './ValueMark.vue'
import { isConnectionErrorMessage } from '../../utils/connection.js'
import { openBrowserExtract, copyExtractLink } from '../../services/browserExtract.js'
import { getValue } from '../../api/wails.js'
import FloatingMessage from '../common/FloatingMessage.vue'
import ExtractMenu from '../common/ExtractMenu.vue'
import './editorShared.css'

const props = defineProps({ keyValue: Object })
const workspaceStore = useWorkspaceStore()
const connectionsStore = useConnectionsStore()
const settingsStore = useSettingsStore()
const { t, lang } = useI18n()
const labels = computed(() => valueSearchLabels[lang.value])
const requestGuard = createRequestGuard(() => ({
  connID: workspaceStore.activeConnID,
  db: workspaceStore.currentDB,
  key: props.keyValue?.key || null,
}))

const entries = ref([])
const copiedEntry = ref(null)
const hasMore = ref(false)
const nextStreamID = ref('')
const totalCount = ref(-1)
const valueLoading = ref(false)
const msg = ref('')
const ok = ref(true)
let copyTimer = null

const displayEntries = computed(() => entries.value)
const totalEntries = computed(() => totalCount.value >= 0 ? totalCount.value : entries.value.length)

// stream entry 的字段会换行，行高不固定：实测 + 估算来窗口化
const streamWrapRef = ref(null)
const streamVirtualizer = useVariableVirtualizer({
  containerRef: streamWrapRef,
  items: displayEntries,
  keyOf: (entry) => entry.id,
  estimate: (entry) => {
    let chars = 0
    const fields = entry.fields || {}
    for (const key of Object.keys(fields)) {
      chars += key.length + String(fields[key]).length + 2
    }
    // 头部一行、字段按每行约 56 个字符估算
    return 42 + Math.max(1, Math.ceil(chars / 56)) * 17
  },
})
const vTopPad = computed(() => streamVirtualizer.topPad.value)
const { location, mark } = useRowLocation(props, {
  items: displayEntries, container: streamWrapRef, reveal: streamVirtualizer.reveal, hasMore,
})
const vBottomPad = computed(() => streamVirtualizer.bottomPad.value)
const windowEntries = computed(() => {
  const list = displayEntries.value
  if (!streamVirtualizer.active.value) {
    return list.map((entry, index) => ({ ...entry, index }))
  }
  const start = streamVirtualizer.start.value
  const end = streamVirtualizer.end.value
  const out = []
  for (let i = start; i < end; i++) {
    out.push({ ...list[i], index: i })
  }
  return out
})

watch(() => props.keyValue, kv => {
  requestGuard.invalidateAll()
  entries.value = kv?.stream_val || []
  hasMore.value = !!kv?.has_more
  nextStreamID.value = kv?.next_stream_id || ''
  totalCount.value = Number.isFinite(kv?.total_count) ? kv.total_count : -1
  valueLoading.value = false
  copiedEntry.value = null
}, { immediate: true })

// —— 浏览器解析：右键行首序号，按 entry ID 定位提取（返回 fields JSON） ——
const extractMenu = reactive({ visible: false, x: 0, y: 0, position: '' })
function openExtractMenu(e, id) {
  // 仅开发者模式且开启本地数据提取 API 时才弹出浏览器入口
  if (!settingsStore.localApiEnabled || !settingsStore.debugMode) return
  extractMenu.x = e.clientX
  extractMenu.y = e.clientY
  extractMenu.position = id
  extractMenu.visible = true
}
async function menuOpen() {
  extractMenu.visible = false
  const opened = await openBrowserExtract({
    key: props.keyValue?.key,
    type: 'stream',
    position: extractMenu.position,
    data: { stream_val: entries.value.map(e => ({ id: e.id, fields: e.fields })), },
    totalCount: totalCount.value,
    hasMore: hasMore.value,
  })
  ok.value = opened
  msg.value = opened ? t('keyEditor.extractOpened') : t('keyEditor.extractFailed')
  setTimeout(() => { msg.value = '' }, 3000)
}
async function menuCopy() {
  extractMenu.visible = false
  const copied = await copyExtractLink({
    key: props.keyValue?.key,
    type: 'stream',
    position: extractMenu.position,
    data: { stream_val: entries.value.map(e => ({ id: e.id, fields: e.fields })), },
    totalCount: totalCount.value,
    hasMore: hasMore.value,
  })
  ok.value = copied
  msg.value = copied ? t('keyEditor.linkCopied') : t('keyEditor.extractFailed')
  setTimeout(() => { msg.value = '' }, 3000)
}

onBeforeUnmount(() => {
  requestGuard.invalidateAll()
  if (copyTimer) clearTimeout(copyTimer)
})

async function loadMore() {
  if (!hasMore.value || valueLoading.value || !nextStreamID.value) return
  const request = requestGuard.begin('load')
  valueLoading.value = true
  try {
    const result = await getValue(request.context.connID, request.context.key, 0, 0, '', nextStreamID.value, 'stream')
    if (!requestGuard.isCurrent(request)) return
    entries.value = mergeStreamEntries(entries.value, result.stream_val)
    hasMore.value = !!result.has_more
    nextStreamID.value = result.next_stream_id || ''
    totalCount.value = Number.isFinite(result.total_count) ? result.total_count : totalCount.value
    connectionsStore.reportConnectionSuccess(request.context.connID)
  } catch (e) {
    if (!requestGuard.isCurrent(request)) return
    const message = e?.message || String(e)
    if (isConnectionErrorMessage(message)) {
      await connectionsStore.handleConnectionFailure(request.context.connID, message)
    }
    if (requestGuard.isCurrent(request)) connectionsStore.showGlobalToast(message, false)
  } finally {
    if (requestGuard.isCurrent(request)) valueLoading.value = false
    requestGuard.finish(request)
  }
}

async function copyEntry(entry) {
  await copyToClipboard(JSON.stringify(entry.fields, null, 2))
  copiedEntry.value = entry.id
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    copiedEntry.value = null
    copyTimer = null
  }, 1200)
}
</script>

<style scoped>
.stream-editor { display: flex; flex-direction: column; height: 100%; gap: 7px; }
.btn-load-more.load-older { width: auto; aspect-ratio: auto; gap: 4px; padding: 0 7px; white-space: nowrap; font-size: var(--ui-font-caption); }
.stream-wrap { flex: 1; overflow-y: auto; position: relative; }
.v-pad { pointer-events: none; }
.stream-entry { border-bottom: 1px solid rgba(241, 245, 249, 0.96); padding: 8px 10px; font-size: 12px; }
.stream-entry:hover { background: rgba(248, 250, 252, 0.9); }
.entry-header { display: flex; align-items: center; gap: 6px; margin-bottom: 5px; }
.entry-header,
.entry-num,
.entry-id,
.btn-entry-copy,
.field-key,
.field-sep {
  user-select: none;
  -webkit-user-select: none;
}
.entry-num {
  background: rgba(236, 254, 255, 0.96);
  color: #0e7490;
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  font-size: 10px;
  min-width: 24px;
  text-align: center;
  flex-shrink: 0;
  font-weight: 600;
}
.entry-id { font-family: monospace; color: #0e7490; font-weight: 500; font-size: 11px; flex: 1; }
.btn-entry-copy {
  margin-left: auto;
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 24px;
  padding: 0 9px;
  background: rgba(255, 255, 255, 0.94);
  color: #475569;
  border: 1px solid rgba(203, 213, 225, 0.96);
  border-radius: var(--radius-sm);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background var(--motion-fast), border-color var(--motion-fast), color var(--motion-fast), transform var(--motion-fast);
  white-space: nowrap;
  flex-shrink: 0;
}
.btn-entry-copy:hover { background: #f8fafc; border-color: #94a3b8; color: #1e293b; transform: translateY(-1px); }
.btn-entry-copy.copied {
  background: rgba(191, 219, 254, 0.96);
  color: #1d4ed8;
  border-color: rgba(96, 165, 250, 0.92);
  transform: translateY(-1px);
  animation: copyPulse 0.26s ease;
}
.entry-fields { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.field-pair {
  display: flex;
  align-items: center;
  gap: 4px;
  background: rgba(236, 254, 255, 0.84);
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(207, 250, 254, 0.96);
  min-width: 0;
}
.field-key { color: #0e7490; font-weight: 600; font-size: 11px; max-width: 45%; overflow-wrap: anywhere; }
.field-sep { color: #94a3b8; }
.field-val {
  color: #1f2937;
  font-family: monospace;
  font-size: 11px;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.stream-editor.theme-dark {
  color: #e2e8f0;
}

.stream-editor.theme-dark .entry-num {
  background: rgba(8, 47, 73, 0.42);
  color: #67e8f9;
}

.stream-editor.theme-dark .stream-entry {
  border-bottom-color: rgba(30, 41, 59, 0.92);
}

.stream-editor.theme-dark .stream-entry:hover {
  background: rgba(30, 41, 59, 0.66);
}

.stream-editor.theme-dark .entry-id,
.stream-editor.theme-dark .field-key {
  color: #67e8f9;
}

.stream-editor.theme-dark .btn-entry-copy {
  background: rgba(15, 23, 42, 0.94);
  color: #cbd5e1;
  border-color: rgba(71, 85, 105, 0.96);
}
.stream-editor.theme-dark .btn-entry-copy.copied {
  background: rgba(30, 64, 175, 0.34);
  color: #dbeafe;
  border-color: rgba(147, 197, 253, 0.72);
  box-shadow: 0 0 14px rgba(59, 130, 246, 0.2);
}

.stream-editor.theme-dark .btn-entry-copy:hover {
  background: rgba(30, 41, 59, 0.96);
  color: #e2e8f0;
  border-color: rgba(103, 232, 249, 0.26);
}

@keyframes copyPulse {
  0% { transform: translateY(0) scale(1); }
  50% { transform: translateY(-1px) scale(1.012); }
  100% { transform: translateY(-1px) scale(1); }
}

.stream-editor.theme-dark .field-pair {
  background: rgba(8, 47, 73, 0.34);
  border-color: rgba(6, 182, 212, 0.18);
}

.stream-editor.theme-dark .field-sep {
  color: #64748b;
}

.stream-editor.theme-dark .field-val {
  color: #cbd5e1;
}

/* 按下时回落到原位，避免只有抬起没有按下反馈 */
.btn-entry-copy:active:not(:disabled),
.btn-load-more:active:not(:disabled) {
  transform: translateY(0) scale(0.985);
}
</style>
