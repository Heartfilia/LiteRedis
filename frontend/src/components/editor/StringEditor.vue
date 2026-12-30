<template>
  <div class="string-editor" :class="`theme-${settingsStore.themeMode || 'light'}`">
    <FloatingMessage :message="msg" :success="ok" />
    <ValueLocation :location="location" />
    <div v-if="props.keyValue?.truncated" class="truncated-hint">⚠️ {{ t('keyEditor.stringTruncated') }}</div>
    <div v-if="readOnlyPreview && !props.keyValue?.truncated" class="truncated-hint">{{ t('reliability.previewReadOnly') }}</div>
    <JsonViewer v-if="treeMode" :data="treeData" :target="location?.target" @filtering="treeFiltering = $event" />
    <textarea v-else ref="area" v-model="localVal" rows="10" spellcheck="false" autocorrect="off" autocapitalize="off" :aria-label="t('keyEditor.value')" :disabled="saving" :readonly="readOnlyPreview || readOnlyConnection" @scroll="syncHighlight" />
    <div v-if="mark" ref="mirror" class="text-highlight" aria-hidden="true"><ValueMark :parts="mark" /></div>
    <StringRangePreview v-if="props.keyValue?.truncated" :key-name="props.keyValue.key" />
    <ConflictComparison v-if="comparisonSnapshot" :snapshot="comparisonSnapshot" @close="comparisonSnapshot = null" />
    <div class="editor-actions">
      <button v-if="conflictSnapshot" class="btn-action" @click="comparisonSnapshot = { ...conflictSnapshot, draft: localVal }">{{ t('conflict.open') }}</button>
      <button
        class="btn-action btn-json"
        :class="{ active: formatApplied }"
        :disabled="saving || readOnlyPreview || (!formatApplied && !localVal.trim())"
        @click="toggleJson"
      ><UiIcon name="format" :size="14" />{{ formatApplied ? t('keyEditor.jsonRestore') : t('keyEditor.jsonFormat') }}</button>
      <button
        class="btn-action btn-json"
        :class="{ active: treeMode }"
        :disabled="saving || readOnlyPreview || !localVal.trim()"
        @click="toggleTreeView"
      >
        <UiIcon :name="treeMode ? 'format' : 'tree'" :size="14" />
        {{ treeMode ? t('keyEditor.jsonTextView') : t('keyEditor.jsonTreeView') }}
      </button>
      <div class="editor-status"><span v-if="isDirty && !readOnlyPreview">{{ t('keyEditor.unsaved') }}</span></div>
      <button class="btn-action" :class="{ copied }" :disabled="readOnlyPreview" @click="copyValue"><UiIcon v-if="!copied" name="copy" :size="14" />{{ copied ? '✓ ' + t('keyEditor.copied') : t('keyEditor.copy') }}</button>
      <DraftComparison v-if="isDirty && !readOnlyPreview && !saving" class="btn-action" :title="keyValue.key" :original="originalVal" :draft="localVal" />
      <button
        :class="[isDirty ? 'btn-primary' : 'btn-action', { 'success-flash': saveFlashing, 'error-flash': errorFlashing }]"
        @click="save"
        :disabled="saving || !isDirty || readOnlyPreview || readOnlyConnection || outcomeUnknown"
      >
        {{ saving ? t('keyEditor.saving') : t('keyEditor.save') }}
      </button>
      <button
        v-if="settingsStore.localApiEnabled && settingsStore.debugMode"
        class="btn-action btn-extract"
        :title="t('keyEditor.browserExtract')"
        :disabled="extracting"
        @click="handleBrowserExtract"
        @contextmenu.prevent
      >🌐</button>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { locateString } from '../../utils/valueLocation.js'
import { jsonTargetFor, parseJsonTargets } from '../../utils/jsonTree.js'
import { useValueLocation } from './useValueLocation.js'
import ValueLocation from './ValueLocation.vue'
import ValueMark from './ValueMark.vue'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useConnectionsStore } from '../../stores/connections.js'
import { useSettingsStore } from '../../stores/settings.js'
import { useI18n } from '../../i18n/index.js'
import { openBrowserExtract } from '../../services/browserExtract.js'
import { copyToClipboard } from '../../utils/clipboard.js'
import { createRequestGuard } from '../../utils/requestGuard.js'
import { setStringChecked } from '../../api/wails.js'
import { formatJsonLossless, parseJsonLossless } from '../../utils/losslessJson.js'
import { registerEditorGuard, editResultMessage } from '../../utils/editSafety.js'
import FloatingMessage from '../common/FloatingMessage.vue'
import JsonViewer from '../common/JsonViewer.vue'
import UiIcon from '../common/UiIcon.vue'
import ConflictComparison from './ConflictComparison.vue'
import DraftComparison from './DraftComparison.vue'
import StringRangePreview from './StringRangePreview.vue'
import './editorShared.css'

const props = defineProps({ keyValue: Object })
const workspaceStore = useWorkspaceStore()
const connectionsStore = useConnectionsStore()
const settingsStore = useSettingsStore()
const { t } = useI18n()
const requestGuard = createRequestGuard(() => ({
  connID: workspaceStore.activeConnID,
  db: workspaceStore.currentDB,
  key: props.keyValue?.key || null,
}))

const localVal = ref(props.keyValue?.string_val || '')
const saving = ref(false)
const msg = ref('')
const ok = ref(true)
const copied = ref(false)
const saveFlashing = ref(false)
const errorFlashing = ref(false)
const originalVal = ref(props.keyValue?.string_val || '')
const formatApplied = ref(false)
// 树形只读视图：只在内容能解析成 JSON 时可用
const treeMode = ref(false)
const treeData = ref(null)
const treeFiltering = ref(false)
const treeSource = ref('')
const isDirty = computed(() => localVal.value !== originalVal.value)
const readOnlyPreview = computed(() => !!(props.keyValue?.truncated || props.keyValue?.read_only_reason))
const readOnlyConnection = computed(() => connectionsStore.isReadOnly(workspaceStore.activeConnID))
const editToken = ref(props.keyValue?.edit_token || '')
const outcomeUnknown = ref(false)
const conflictSnapshot = ref(null)
const comparisonSnapshot = ref(null)
watch(() => [workspaceStore.activeConnID, workspaceStore.currentDB, props.keyValue?.key], () => {
  conflictSnapshot.value = null
  comparisonSnapshot.value = null
}, { flush: 'sync' })
const unregisterEditor = registerEditorGuard(Symbol('string'), () => ({ dirty: isDirty.value && !readOnlyPreview.value, saving: saving.value, discard: () => { localVal.value = originalVal.value } }))
onBeforeUnmount(unregisterEditor)
const area = ref(null)
const mirror = ref(null)
const { location: sourceLocation } = useValueLocation(props, hit => {
  const mark = !readOnlyPreview.value && locateString(hit, localVal.value)
  return { mark, status: mark ? 'located' : 'changed' }
})
// All retained offsets for one search share the same parse. Keep the
// displayed tree mounted when the search cursor or query changes.
const sourceHits = computed(() => {
  const source = sourceLocation.value
  return source?.mark ? source.hit.group?.matches ?? [source.hit] : null
})
const matchedDocument = computed(() => {
  if (!sourceHits.value) return null
  try { return parseJsonTargets(localVal.value, sourceHits.value) } catch { return null }
})
const mark = computed(() => treeMode.value ? null : sourceLocation.value?.mark)
const location = computed(() => {
  const source = sourceLocation.value
  if (!treeMode.value || !source?.mark) return source
  const { hit } = source
  if (treeFiltering.value) return { hit, status: 'treeFilter' }
  if (treeSource.value !== localVal.value) return { hit, status: 'changed' }
  const target = jsonTargetFor(matchedDocument.value, hit.offset)
  if (!target) return { hit, status: 'tree' }
  return { hit, target, mark: target.parts, status: 'located' }
})

function showTree(data) {
  treeSource.value = localVal.value
  treeData.value = data
  treeMode.value = true
}

function closeTree() {
  treeMode.value = false
  treeData.value = null
  treeSource.value = ''
  treeFiltering.value = false
}

// Mirror the textarea's wrapping, without focusing the editor, changing
// its selection, or turning a result click into a pending edit.
function syncHighlight() {
  if (!mirror.value || !area.value) return
  mirror.value.scrollTop = area.value.scrollTop
  mirror.value.scrollLeft = area.value.scrollLeft
}
watch(mark, async (parts, _, onCleanup) => {
  if (!parts) return
  let cancelled = false, observer
  onCleanup(() => { cancelled = true; observer?.disconnect() })
  await nextTick()
  const el = area.value, layer = mirror.value
  if (cancelled || !layer || !el) return
  const measure = () => {
    Object.assign(layer.style, {
      top: `${el.offsetTop + el.clientTop}px`, left: `${el.offsetLeft + el.clientLeft}px`,
      width: `${el.clientWidth}px`, height: `${el.clientHeight}px`,
    })
    syncHighlight()
  }
  measure()
  const target = layer.querySelector('mark')
  el.scrollTop = Math.max(0, target.offsetTop - el.clientHeight / 2 + target.offsetHeight / 2)
  syncHighlight()
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    observer.observe(el)
  }
}, { immediate: true, flush: 'post' })
let saveFlashTimer = null
let errorFlashTimer = null

function triggerSaveFlash() {
  if (saveFlashTimer) clearTimeout(saveFlashTimer)
  if (errorFlashTimer) {
    clearTimeout(errorFlashTimer)
    errorFlashTimer = null
  }
  errorFlashing.value = false
  saveFlashing.value = true
  saveFlashTimer = setTimeout(() => {
    saveFlashing.value = false
    saveFlashTimer = null
  }, 1100)
}

function triggerErrorFlash() {
  if (errorFlashTimer) clearTimeout(errorFlashTimer)
  if (saveFlashTimer) {
    clearTimeout(saveFlashTimer)
    saveFlashTimer = null
  }
  saveFlashing.value = false
  errorFlashing.value = true
  errorFlashTimer = setTimeout(() => {
    errorFlashing.value = false
    errorFlashTimer = null
  }, 1300)
}

watch(() => props.keyValue, (kv) => {
  requestGuard.invalidateAll()
  saving.value = false
  localVal.value = kv?.string_val || ''
  originalVal.value = kv?.string_val || ''
  editToken.value = kv?.edit_token || ''
  outcomeUnknown.value = false
  conflictSnapshot.value = null
  comparisonSnapshot.value = null
  formatApplied.value = false
  closeTree()
  // A fresh result preview may open the tree. Later clicks and cursor
  // changes respect the user's selected view in this tab.
  if (sourceLocation.value?.mark && /^\s*(?:\[|\{)/.test(localVal.value)) {
    const doc = matchedDocument.value
    if (jsonTargetFor(doc, sourceLocation.value.hit.offset)) showTree(doc.data)
  }
  msg.value = ''
}, { immediate: true })

onBeforeUnmount(() => {
  requestGuard.invalidateAll()
  if (saveFlashTimer) clearTimeout(saveFlashTimer)
  if (errorFlashTimer) clearTimeout(errorFlashTimer)
})

const JSON_FORMAT_LIMIT = 2 * 1024 * 1024

function formatJson() {
  if (localVal.value.length > JSON_FORMAT_LIMIT) {
    ok.value = false
    msg.value = t('keyEditor.jsonTooLarge')
    setTimeout(() => { msg.value = '' }, 3000)
    return
  }
  try {
    localVal.value = formatJsonLossless(localVal.value)
    formatApplied.value = true
    ok.value = true
    msg.value = t('keyEditor.jsonFormatted')
    setTimeout(() => { msg.value = '' }, 1800)
  } catch (e) {
    ok.value = false
    msg.value = t('keyEditor.jsonInvalid')
    setTimeout(() => { msg.value = '' }, 2600)
  }
}

function toggleTreeView() {
  if (treeMode.value) {
    closeTree()
    return
  }
  try {
    if (localVal.value.length > JSON_FORMAT_LIMIT) throw new Error('preview too large')
    const doc = matchedDocument.value
    showTree(doc ? doc.data : parseJsonLossless(localVal.value))
  } catch (e) {
    ok.value = false
    msg.value = t('keyEditor.jsonInvalid')
    setTimeout(() => { msg.value = '' }, 2600)
  }
}

// 恢复成该 key 在 Redis 中的原始 value（未保存的改动会被丢弃）
function restoreJson() {
  localVal.value = originalVal.value
  if (treeMode.value) {
    try {
      showTree(parseJsonLossless(localVal.value))
    } catch {
      closeTree()
    }
  }
  formatApplied.value = false
  ok.value = true
  msg.value = t('keyEditor.jsonRestored')
  setTimeout(() => { msg.value = '' }, 1800)
}

function toggleJson() {
  if (formatApplied.value) {
    restoreJson()
    return
  }
  formatJson()
}

async function copyValue() {
  if (readOnlyPreview.value) return
  const result = await copyToClipboard(localVal.value)
  if (result) {
    copied.value = true
    setTimeout(() => { copied.value = false }, 1500)
  }
}

const extracting = ref(false)
async function handleBrowserExtract() {
  extracting.value = true
  try {
    const opened = await openBrowserExtract({
      key: props.keyValue?.key,
      type: 'string',
      position: '0',
      data: { string_val: originalVal.value },
      totalCount: 1,
      hasMore: false,
    })
    ok.value = opened
    msg.value = opened ? t('keyEditor.extractOpened') : t('keyEditor.extractFailed')
    setTimeout(() => { msg.value = '' }, 3000)
  } finally {
    extracting.value = false
  }
}

async function save() {
  if (saving.value || readOnlyPreview.value || readOnlyConnection.value || outcomeUnknown.value) return
  const request = requestGuard.begin('save')
  const value = localVal.value
  saving.value = true
  msg.value = ''
  try {
    const result = await setStringChecked(request.context.connID, request.context.db, request.context.key, value, editToken.value)
    if (!requestGuard.isCurrent(request)) return
    conflictSnapshot.value = result.code === 'conflict'
      ? { ...request.context, original: originalVal.value, draft: value, isHash: false }
      : null
    comparisonSnapshot.value = null
    outcomeUnknown.value = ['outcome_unknown', 'partial_possible'].includes(result.code)
    ok.value = result.success
    msg.value = result.success ? t('keyEditor.saveSuccess') : editResultMessage(result)
    if (result.success) {
      originalVal.value = value
      editToken.value = result.edit_token || ''
      // 保存后格式化内容已成为“原始值”，按钮回到「格式化」
      formatApplied.value = false
      triggerSaveFlash()
    } else {
      triggerErrorFlash()
    }
  } catch(e) {
    if (requestGuard.isCurrent(request)) {
      outcomeUnknown.value = true
      ok.value = false
      msg.value = t('reliability.outcomeUnknown') + ' ' + (e.message || String(e))
      triggerErrorFlash()
    }
  } finally {
    if (requestGuard.isCurrent(request)) saving.value = false
    requestGuard.finish(request)
  }
}
</script>

<style scoped>
.string-editor {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 7px;
  height: 100%;
  min-height: 0;
  background: transparent;
}
.string-editor.theme-dark {
  color: #e2e8f0;
}
.truncated-hint {
  font-size: 12px;
  color: #b45309;
  background: rgba(251, 191, 36, 0.12);
  border: 1px solid rgba(251, 191, 36, 0.35);
  border-radius: var(--radius-sm);
  padding: 5px 10px;
}
textarea {
  flex: 1; resize: none; padding: 10px 12px;
  border: 1px solid rgba(203, 213, 225, 0.96); border-radius: var(--radius-md);
  font-family: monospace; font-size: 13px; outline: none;
  line-height: 1.6; color: #1f2937;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.98), rgba(248, 250, 252, 0.94));
  transition: border-color var(--motion-base), box-shadow var(--motion-base), background var(--motion-base);
  min-height: 0;
}
.string-editor.theme-dark textarea {
  background: linear-gradient(180deg, rgba(17, 24, 39, 0.985), rgba(11, 18, 32, 0.995));
  color: #e2e8f0;
  border-color: rgba(71, 85, 105, 0.96);
  box-shadow: inset 0 1px 0 rgba(148, 163, 184, 0.04);
}
textarea:focus { border-color: rgba(96, 165, 250, 0.92); box-shadow: 0 0 0 3px rgba(191, 219, 254, 0.32); background: #fff; }
.string-editor.theme-dark textarea:focus {
  background: linear-gradient(180deg, rgba(17, 24, 39, 0.99), rgba(11, 18, 32, 1));
  box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.2);
}
.editor-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
  min-height: var(--editor-footer-height);
  padding: 0 12px;
  border-top: 1px solid rgba(226, 232, 240, 0.95);
  margin: -1px -12px 0;
  flex-shrink: 0;
  background: linear-gradient(180deg, rgba(248, 250, 252, 0.96), rgba(241, 245, 249, 0.98));
}
.editor-status { margin-right: auto; color: var(--ui-secondary); font-size: var(--ui-font-caption); }
.editor-status span::before { content: ''; display: inline-block; width: 6px; height: 6px; margin: 0 5px 1px; border-radius: 50%; background: #d99024; }
.string-editor .editor-actions button { min-height: 28px; gap: 5px; padding: 0 10px; font-size: var(--ui-font-body); font-weight: 500; }
.string-editor .editor-actions .btn-action:not(.success-flash, .error-flash, .copied, .active) {
  background: transparent; border-color: transparent; color: var(--ui-secondary);
}
.string-editor .editor-actions .btn-action:not(.success-flash, .error-flash, .copied, .active):enabled:hover { background: var(--ui-hover); color: var(--ui-accent); }
.string-editor .editor-actions .btn-primary:enabled:not(.success-flash,.error-flash) { color: white; background: var(--ui-accent-solid); border-color: transparent; }
.string-editor .editor-actions .btn-primary:enabled:not(.success-flash,.error-flash):hover { background: var(--ui-accent-hover); color: white; }
.string-editor > textarea[rows], .text-highlight {
  font: var(--ui-font-title)/1.7 var(--ui-code);
  tab-size: 2;
  padding: 12px 14px;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
.text-highlight {
  position: absolute; box-sizing: border-box; overflow: hidden; pointer-events: none;
  user-select: none; color: transparent; border: 0;
}
.text-highlight::after { content: '\200b'; }
.text-highlight :deep(mark) { background: rgba(255, 189, 32, .46); color: transparent; border-radius: 2px; }
.string-editor > textarea[rows] {
  border-color: var(--surface-border);
  background: var(--ui-input);
  color: var(--surface-text);
}
.string-editor > textarea[rows]:focus { border-color: var(--ui-accent); box-shadow: var(--ui-focus); }
.string-editor.theme-dark .editor-actions {
  border-top-color: rgba(51, 65, 85, 0.92);
  background: linear-gradient(180deg, rgba(17, 24, 39, 0.995), rgba(8, 15, 29, 1));
}
.btn-action {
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
}
.btn-action:hover { background: #f8fafc; border-color: #94a3b8; color: #1e293b; transform: translateY(-1px); }
.btn-action.copied {
  background: rgba(191, 219, 254, 0.96);
  color: #1d4ed8;
  border-color: rgba(96, 165, 250, 0.92);
  transform: translateY(-1px);
  animation: copyPulse 0.26s ease;
}
.string-editor.theme-dark .btn-action {
  background: linear-gradient(180deg, rgba(17, 24, 39, 0.98), rgba(8, 15, 29, 0.98));
  color: #dbe4f0;
  border-color: rgba(71, 85, 105, 0.96);
}
.string-editor.theme-dark .btn-action.copied {
  background: rgba(30, 64, 175, 0.34);
  color: #dbeafe;
  border-color: rgba(147, 197, 253, 0.72);
  box-shadow: 0 0 14px rgba(59, 130, 246, 0.2);
}
.string-editor.theme-dark .btn-action:hover {
  background: rgba(30, 41, 59, 0.96);
  border-color: #60a5fa;
  color: #e2e8f0;
}
/* 格式化 / 树形：触发状态高亮 */
.btn-json.active {
  background: rgba(219, 234, 254, 0.98);
  border-color: rgba(96, 165, 250, 0.92);
  color: #1d4ed8;
  box-shadow: 0 0 0 1px rgba(191, 219, 254, 0.7) inset;
}
.btn-json.active:hover {
  background: rgba(219, 234, 254, 1);
  border-color: rgba(59, 130, 246, 0.95);
  color: #1e40af;
}
.string-editor.theme-dark .btn-json.active {
  background: rgba(30, 64, 175, 0.34);
  border-color: rgba(96, 165, 250, 0.56);
  color: #dbeafe;
  box-shadow: 0 0 0 1px rgba(96, 165, 250, 0.24) inset;
}
.btn-action:disabled {
  cursor: default;
  opacity: 0.72;
}
.btn-primary {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 24px;
  padding: 0 10px;
  background: linear-gradient(180deg, #ffffff, #f8fbff);
  color: #2563eb;
  border: 1px solid rgba(191, 219, 254, 0.96);
  border-radius: var(--radius-sm);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background var(--motion-base), border-color var(--motion-base), color var(--motion-base), transform var(--motion-base);
  white-space: nowrap;
}
.btn-primary:hover { background: linear-gradient(180deg, #f8fbff, #eff6ff); border-color: #60a5fa; color: #1d4ed8; transform: translateY(-1px); }
.btn-primary:disabled { background: #f8fafc; color: #94a3b8; border-color: #d1d5db; cursor: not-allowed; }
.btn-primary.success-flash,
.btn-action.success-flash {
  background: rgba(220, 252, 231, 0.96);
  color: #166534;
  border-color: rgba(110, 231, 183, 0.92);
  box-shadow: 0 0 0 1px rgba(187, 247, 208, 0.7) inset, 0 8px 18px rgba(34, 197, 94, 0.14);
  animation: successFlashPulse 0.42s ease;
}
.btn-primary.error-flash,
.btn-action.error-flash {
  background: rgba(255, 241, 242, 0.98);
  color: #991b1b;
  border-color: rgba(253, 164, 175, 0.9);
  box-shadow: 0 0 0 1px rgba(254, 202, 202, 0.78) inset, 0 8px 18px rgba(239, 68, 68, 0.14);
  animation: errorFlashPulse 0.48s ease;
}
.string-editor.theme-dark .btn-primary {
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.98), rgba(10, 17, 30, 0.98));
  color: #dbeafe;
  border-color: rgba(71, 85, 105, 0.96);
  box-shadow: 0 8px 18px rgba(30, 64, 175, 0.22);
}
.string-editor.theme-dark .btn-primary.success-flash,
.string-editor.theme-dark .btn-action.success-flash {
  background: rgba(9, 59, 44, 0.94);
  color: #d1fae5;
  border-color: rgba(52, 211, 153, 0.5);
  box-shadow: 0 0 0 1px rgba(167, 243, 208, 0.08) inset, 0 10px 22px rgba(5, 150, 105, 0.22);
}
.string-editor.theme-dark .btn-primary.error-flash,
.string-editor.theme-dark .btn-action.error-flash {
  background: rgba(76, 20, 27, 0.94);
  color: #ffe4e6;
  border-color: rgba(251, 113, 133, 0.42);
  box-shadow: 0 0 0 1px rgba(255, 228, 230, 0.06) inset, 0 10px 22px rgba(190, 24, 93, 0.18);
}
.string-editor.theme-dark .btn-primary:hover {
  background: linear-gradient(180deg, rgba(30, 64, 175, 0.2), rgba(30, 41, 59, 0.98));
  box-shadow: 0 10px 22px rgba(30, 64, 175, 0.28);
}
@keyframes successFlashPulse {
  0% {
    transform: translateY(0) scale(1);
  }

  48% {
    transform: translateY(-1px) scale(1.02);
  }

  100% {
    transform: translateY(0) scale(1);
  }
}

@keyframes errorFlashPulse {
  0% {
    transform: translateY(0) scale(1);
  }

  38% {
    transform: translateY(-1px) scale(1.015);
  }

  72% {
    transform: translateY(0) scale(0.995);
  }
  100% {
    transform: translateY(0) scale(1);
  }
}

@keyframes copyPulse {
  0% { transform: translateY(0) scale(1); }
  50% { transform: translateY(-1px) scale(1.012); }
  100% { transform: translateY(-1px) scale(1); }
}

/* 按下时回落到原位，避免只有抬起没有按下反馈 */
.btn-action:active:not(:disabled),
.btn-primary:active:not(:disabled) {
  transform: translateY(0) scale(0.985);
}
</style>
