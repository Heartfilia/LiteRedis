<template>
  <div class="key-editor" :class="`theme-${settingsStore.themeMode || 'light'}`">
    <!-- 未选中 key -->
    <div v-if="!selectedKey" class="empty-state workspace-start">
      <UiIcon v-if="workspaceStore.activeConnID" name="key" :size="36" />
      <svg v-else viewBox="0 0 40 40" width="44" height="44" aria-hidden="true" class="start-mark">
        <path d="M2 28l18 8 18-8-6-2.8-12 5.4-12-5.4Z" fill="currentColor" opacity=".55" />
        <path d="M2 20l18 8 18-8-6-2.8-12 5.4-12-5.4Z" fill="currentColor" opacity=".8" />
        <path d="M2 12l18 8 18-8-18-8Z" fill="currentColor" />
      </svg>
      <h2>{{ workspaceStore.activeConnID ? t('keyEditor.noSelection') : t('keyEditor.workspace') }}</h2>
      <div class="start-actions">
        <button v-if="!workspaceStore.activeConnID" type="button" @click="openConnManager()">
          <UiIcon name="connection" />{{ t('sidebar.manageConn') }}<UiIcon name="chevron" :size="13" />
        </button>
        <button type="button" @click="openPalette">
          <UiIcon name="search" />{{ t('sidebar.palette') }}<kbd>{{ paletteShortcut }}</kbd>
        </button>
        <button v-if="!workspaceStore.activeConnID" type="button" @click="openSettings()">
          <UiIcon name="settings" />{{ t('cmdk.openSettings') }}<UiIcon name="chevron" :size="13" />
        </button>
      </div>
    </div>

    <!-- 加载中 -->
    <div v-else-if="keyValueLoading" class="empty-state loading-state">
      <div class="spinner"></div>
      <span>{{ t('keyEditor.loading') }}</span>
    </div>

    <!-- 加载错误 -->
    <div v-else-if="keyValueError" class="empty-state error-state">
      <div class="error-icon">⚠</div>
      <div class="error-text">{{ keyValueError }}</div>
      <button class="btn-retry" @click="refreshKey">{{ t('keyEditor.retry') }}</button>
    </div>

    <!-- key 详情 -->
    <template v-else-if="keyValue">
      <!-- 顶部元信息栏 -->
      <div class="key-header">
        <div class="key-meta">
          <!-- key 名点击即复制 -->
          <button type="button"
            class="key-name"
            :title="keyCopied ? t('keyEditor.copiedKeyName') : t('keyEditor.copyKeyName')"
            :class="{ copied: keyCopied }"
            @click="copyKeyName"
          >{{ keyValue.key }}</button>
          <span class="type-badge" :style="{ background: typeColor.bg, color: typeColor.text }">
            {{ typeColor.label }}
          </span>
          <button
            ref="ttlTriggerRef"
            class="ttl-chip"
            :class="ttlChipClass"
            :title="liveTTL === -1 ? t('keyEditor.permanent') : liveTTL >= 0 && liveTTL !== null ? `${liveTTL} s` : 'TTL'"
            :aria-expanded="editingTTL"
            type="button"
            :disabled="activeReadOnly"
            @click="toggleTTLEdit"
          >
            <UiIcon name="clock" :size="13" /> TTL <span v-if="liveTTL === -1">∞</span><span v-else-if="liveTTL != null && liveTTL >= 0">{{ liveTTL }}s</span>
          </button>
          <span v-if="activeReadOnly" class="readonly-chip" :title="t('keyEditor.readOnlyHint')">🔒</span>
        </div>
        <div class="key-actions">
          <button
            class="btn-tiny icon-btn top-action-btn"
            :title="activeReadOnly ? t('keyEditor.readOnlyHint') : t('keyEditor.rename')"
            :disabled="activeReadOnly || renamePending"
            @click="startRename"
          >
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
              <path
                d="M4.75 19.25l4.05-.88L18.35 8.82a2.14 2.14 0 000-3.03l-.14-.14a2.14 2.14 0 00-3.03 0L5.63 15.2l-.88 4.05z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M13.75 7.08l3.17 3.17"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
              />
            </svg>
          </button>
          <button class="btn-tiny icon-btn top-action-btn compare-key" :aria-label="t('keyEditor.compare')" :title="t('keyEditor.compare')" @click="showCompare = true">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
              <path d="M9 4H4a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M15 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5M12 2v20M6 9h3M15 15h3"/>
            </svg>
          </button>
          <button class="btn-tiny icon-btn top-action-btn" :title="t('keyEditor.refresh')" @click="refreshKey">
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
              <path
                d="M19.25 10.25a7.35 7.35 0 00-13.38-3.1L4.75 8.72"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M4.7 4.55v4.2h4.2"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M4.75 13.75a7.35 7.35 0 0013.38 3.1l1.12-1.57"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M19.3 19.45v-4.2h-4.2"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <InlineDeleteConfirm
            v-if="!activeReadOnly"
            class="header-delete-confirm header-action-delete"
            :label="t('keyEditor.delete')"
            :confirm-text="t('keyEditor.confirmDelete')"
            :reset-token="selectedKey || ''"
            :icon-only="true"
            @confirm="doDelete"
          />
        </div>
      </div>

      <Teleport to="body">
        <div
          v-if="editingTTL"
          ref="ttlPopoverRef"
          class="ttl-popover"
          :class="`theme-${settingsStore.themeMode || 'light'}`"
          :style="ttlPopoverStyle"
        >
          <TTLEditor :initial-seconds="initialTTL" :save="workspaceStore.updateTTL" @close="closeTTLEdit" />
        </div>
      </Teleport>

      <!-- 重命名输入 -->
      <KeyCompare v-if="showCompare" :conn-id="workspaceStore.activeConnID" :db="workspaceStore.currentDB" :key-name="selectedKey" @close="showCompare = false" />
      <div v-if="renamingKey" class="rename-bar">
        <input v-model="newKeyName" :disabled="renamePending || activeReadOnly" :placeholder="t('keyEditor.renameInput')" @keydown.enter="doRename" @keydown.esc="cancelRename" />
        <button class="btn-xs" :disabled="!canConfirmRename" @click="doRename">{{ t('keyEditor.renameConfirm') }}</button>
        <button class="btn-xs" :disabled="renamePending" @click="cancelRename">{{ t('keyEditor.renameCancel') }}</button>
        <span v-if="renameMsg" class="rename-msg">{{ renameMsg }}</span>
      </div>

      <!-- 保护模式提示：写操作会被后端拒绝，先说明原因 -->
      <div v-if="activeReadOnly" class="readonly-banner">
        🔒 {{ t('keyEditor.readOnlyBanner') }}
      </div>

      <!-- Value 编辑器（按类型分发） -->
      <div class="editor-body">
        <div v-if="keyValueRefreshing && keyValue.type === 'list'" class="refresh-overlay">
          <div class="refresh-overlay-chip">
            <div class="spinner refresh-spinner"></div>
            <span>{{ t('keyEditor.loading') }}</span>
          </div>
        </div>
        <StringEditor v-if="keyValue.type === 'string'" :keyValue="keyValue" />
        <HashEditor   v-else-if="keyValue.type === 'hash'"   :keyValue="keyValue" />
        <ListEditor   v-else-if="keyValue.type === 'list'"   :keyValue="keyValue" />
        <SetEditor    v-else-if="keyValue.type === 'set'"    :keyValue="keyValue" />
        <ZSetEditor   v-else-if="keyValue.type === 'zset'"   :keyValue="keyValue" />
        <StreamEditor v-else-if="keyValue.type === 'stream'" :keyValue="keyValue" />
        <div v-else class="empty-state">{{ t('keyEditor.unsupportedType', { type: keyValue.type }) }}</div>
      </div>
    </template>

    <div v-else class="empty-state">
      <button class="btn-retry" @click="refreshKey">{{ t('keyEditor.reload') }}</button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, inject, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import UiIcon from '../common/UiIcon.vue'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useConnectionsStore } from '../../stores/connections.js'
import { useSettingsStore } from '../../stores/settings.js'
import { useI18n } from '../../i18n/index.js'
import { copyToClipboard } from '../../utils/clipboard.js'
import { getKeyInfo } from '../../api/wails.js'
import { getTypeColor } from '../../utils/typeColors.js'
import StringEditor from './StringEditor.vue'
import HashEditor from './HashEditor.vue'
import ListEditor from './ListEditor.vue'
import SetEditor from './SetEditor.vue'
import ZSetEditor from './ZSetEditor.vue'
import StreamEditor from './StreamEditor.vue'
import KeyCompare from './KeyCompare.vue'
import TTLEditor from '../common/TTLEditor.vue'
import InlineDeleteConfirm from '../common/InlineDeleteConfirm.vue'
import { isConnectionErrorMessage } from '../../utils/connection.js'

const { t } = useI18n()
const openConnManager = inject('openConnManager')
const openSettings = inject('openSettings')
const openPalette = inject('openPalette')
const paletteShortcut = /Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'

const workspaceStore = useWorkspaceStore()
const connectionsStore = useConnectionsStore()
const settingsStore = useSettingsStore()
const selectedKey = computed(() => workspaceStore.selectedKey)
const showCompare = ref(false)
watch([selectedKey, () => workspaceStore.activeConnID, () => workspaceStore.currentDB], () => {
  showCompare.value = false
  cancelRename()
})
const keyValue = computed(() => workspaceStore.keyValue)
const keyValueLoading = computed(() => workspaceStore.keyValueLoading)
const keyValueRefreshing = computed(() => workspaceStore.keyValueRefreshing)
const keyValueError = computed(() => workspaceStore.keyValueError)
const typeColor = computed(() => getTypeColor(keyValue.value?.type, settingsStore.themeMode))
const ttlTriggerRef = ref(null)
const ttlPopoverRef = ref(null)
const ttlPopoverStyle = ref({})

// 复制 key 名（点击 key-name 触发）
const keyCopied = ref(false)
async function copyKeyName() {
  const k = keyValue.value?.key || selectedKey.value || ''
  if (!k) return
  await copyToClipboard(k)
  keyCopied.value = true
  setTimeout(() => { keyCopied.value = false }, 1500)
}

// TTL 编辑
const editingTTL = ref(false)
const initialTTL = ref(-2)
function startTTLEdit() {
  initialTTL.value = currentTTLValue()
  editingTTL.value = true
  nextTick(updateTTLPopoverPosition)
}
function closeTTLEdit() {
  editingTTL.value = false
}
function toggleTTLEdit() {
  if (editingTTL.value) {
    closeTTLEdit()
    return
  }
  startTTLEdit()
}

// 重命名
const renamingKey = ref(false)
const newKeyName = ref('')
const renameMsg = ref('')
// 保护模式：后端会拒绝写操作，界面同步禁用，避免点了才报错
const activeReadOnly = computed(() => connectionsStore.isReadOnly(workspaceStore.activeConnID))
const renamePending = computed(() => !!workspaceStore._requestTokens.renameKey)
watch([selectedKey, () => workspaceStore.activeConnID, () => workspaceStore.currentDB, activeReadOnly], closeTTLEdit)
const canConfirmRename = computed(() => {
  const next = newKeyName.value.trim()
  return !renamePending.value && !activeReadOnly.value && !!next && next !== (selectedKey.value || '')
})
function startRename() {
  if (activeReadOnly.value) return
  newKeyName.value = selectedKey.value
  renamingKey.value = true
  renameMsg.value = ''
}
function cancelRename() {
  renamingKey.value = false
  newKeyName.value = ''
  renameMsg.value = ''
}
async function doRename() {
  if (activeReadOnly.value || !canConfirmRename.value) return
  const result = await workspaceStore.renameCurrentKey(newKeyName.value.trim())
  if (result?.cancelled || result?.stale) return
  if (result?.success) {
    cancelRename()
  } else if (result?.code === 'conflict') {
    renameMsg.value = t('keyEditor.renameConflict')
  } else {
    renameMsg.value = result?.message || t('keyEditor.renameFailed')
  }
}

// 刷新
async function refreshKey() {
  if (!selectedKey.value) return
  const preserveCurrentValue = keyValue.value?.type === 'list'
  if (preserveCurrentValue) {
    try {
      const info = await getKeyInfo(workspaceStore.activeConnID, selectedKey.value)
      if (workspaceStore.keyValue && workspaceStore.keyValue.key === selectedKey.value) {
        workspaceStore.keyValue = {
          ...workspaceStore.keyValue,
          ttl: info.ttl,
          total_count: typeof info.count === 'number' ? info.count : workspaceStore.keyValue.total_count,
        }
      }
    } catch (e) {}
  }
  await workspaceStore.selectKey(selectedKey.value, { preserveCurrentValue })
  if (keyValueError.value && isConnectionErrorMessage(keyValueError.value)) {
    await connectionsStore.handleConnectionFailure(workspaceStore.activeConnID, keyValueError.value)
  }
}

async function doDelete() {
  if (activeReadOnly.value) return
  await workspaceStore.deleteCurrentKey()
}

// TTL 自动更新
const liveTTL = ref(null)
let ttlTimer = null

const ttlChipClass = computed(() => {
  const ttl = liveTTL.value !== null ? liveTTL.value : keyValue.value?.ttl
  return {
    active: typeof ttl === 'number' && ttl >= 0,
    permanent: ttl === -1,
    missing: ttl === -2 || ttl === null || ttl === undefined,
  }
})

function currentTTLValue() {
  const ttl = liveTTL.value !== null ? liveTTL.value : keyValue.value?.ttl
  if (ttl === null || ttl === undefined) return -2
  return ttl
}

function updateTTLPopoverPosition() {
  const rect = ttlTriggerRef.value?.getBoundingClientRect()
  if (!rect) return
  const width = ttlPopoverRef.value?.offsetWidth || 306
  ttlPopoverStyle.value = {
    top: `${rect.bottom + 8}px`,
    left: `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`,
  }
}

function handleTTLOutsidePointer(event) {
  if (!editingTTL.value) return
  const target = event.target
  if (ttlTriggerRef.value?.contains(target)) return
  if (ttlPopoverRef.value?.contains(target)) return
  if (target.closest?.('.confirmation-overlay')) return
  closeTTLEdit()
}

function handleTTLViewportChange() {
  if (editingTTL.value) {
    updateTTLPopoverPosition()
  }
}

watch([() => keyValue.value?.ttl, keyValue, () => workspaceStore.ttlRevision], ([ttl]) => {
  liveTTL.value = ttl ?? null
  if (ttlTimer) { clearInterval(ttlTimer); ttlTimer = null }
  if (typeof ttl === 'number' && ttl > 0) {
    ttlTimer = setInterval(() => {
      if (liveTTL.value > 0) {
        liveTTL.value--
      } else {
        clearInterval(ttlTimer)
        ttlTimer = null
      }
    }, 1000)
  }
}, { immediate: true })

onBeforeUnmount(() => {
  if (ttlTimer) { clearInterval(ttlTimer); ttlTimer = null }
})

onMounted(() => {
  window.addEventListener('literedis:refresh-key', refreshKey)
  document.addEventListener('pointerdown', handleTTLOutsidePointer, true)
  window.addEventListener('resize', handleTTLViewportChange)
  window.addEventListener('scroll', handleTTLViewportChange, true)
})

onBeforeUnmount(() => {
  window.removeEventListener('literedis:refresh-key', refreshKey)
  document.removeEventListener('pointerdown', handleTTLOutsidePointer, true)
  window.removeEventListener('resize', handleTTLViewportChange)
  window.removeEventListener('scroll', handleTTLViewportChange, true)
})
</script>

<style scoped>
.key-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--app-panel-bg, var(--surface-raised));
}
.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #9ca3af;
  font-size: 13px;
  gap: 12px;
  padding: 24px;
  text-align: center;
}
.workspace-start { color: var(--surface-muted); gap: 14px; }
.start-mark { color: #e85953; }
.workspace-start h2 { font-size: 17px; color: var(--surface-text); font-weight: 600; }
.start-actions { width: min(266px, 100%); display: grid; gap: 3px; }
.start-actions button {
  color: var(--ui-secondary); display: flex; gap: 10px; padding: 0 12px;
  align-items: center; min-height: 39px; background: transparent; border: none;
  border-radius: 8px; cursor: pointer; font-size: var(--ui-font-title);
}
.start-actions button:hover { color: var(--ui-accent); background: var(--ui-hover); }
.start-actions button > :first-child { color: var(--ui-accent); }
.start-actions button > :last-child { margin-left: auto; color: var(--surface-muted); }
.start-actions kbd { font: 11px/1.6 var(--ui-code); padding: 1px 6px; border-radius: 5px; border: 1px solid var(--surface-border); background: var(--surface-chrome); }
.loading-state { color: #6b7280; }
.key-editor.theme-dark .loading-state {
  color: #94a3b8;
}
.spinner {
  width: 28px;
  height: 28px;
  border: 3px solid #e5e7eb;
  border-top-color: #3b82f6;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.error-state { color: #991b1b; }
.key-editor.theme-dark .error-state {
  color: #fca5a5;
}
.error-icon { font-size: 28px; }
.error-text {
  max-width: 520px;
  text-align: center;
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  background: linear-gradient(180deg, rgba(255, 241, 242, 0.98), rgba(254, 226, 226, 0.98));
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid rgba(254, 202, 202, 0.9);
  word-break: break-all;
  color: #991b1b;
  box-shadow: 0 10px 24px rgba(248, 113, 113, 0.08);
}
.btn-retry {
  min-height: 32px;
  padding: 0 16px;
  border: 1px solid rgba(191, 219, 254, 0.92);
  border-radius: 10px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  background: linear-gradient(180deg, #ffffff, #f8fbff);
  color: #2563eb;
  box-shadow: 0 10px 20px rgba(191, 219, 254, 0.18);
  transition: background var(--motion-base) ease, transform var(--motion-base) ease, box-shadow var(--motion-base) ease;
}
.btn-retry:hover {
  background: linear-gradient(180deg, #f8fbff, #eff6ff);
  transform: translateY(-1px);
  box-shadow: 0 12px 22px rgba(191, 219, 254, 0.24);
}
.key-editor.theme-dark .error-text {
  background: linear-gradient(180deg, rgba(127, 29, 29, 0.34), rgba(69, 10, 10, 0.28));
  border-color: rgba(248, 113, 113, 0.24);
  color: #fecaca;
  box-shadow: 0 14px 28px rgba(2, 6, 23, 0.18);
}
.key-editor.theme-dark .btn-retry {
  border-color: rgba(71, 85, 105, 0.96);
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.98), rgba(15, 23, 42, 0.98));
  color: #93c5fd;
  box-shadow: 0 10px 20px rgba(2, 6, 23, 0.26);
}
.key-editor.theme-dark .btn-retry:hover {
  background: linear-gradient(180deg, rgba(30, 64, 175, 0.18), rgba(30, 41, 59, 0.98));
  box-shadow: 0 12px 24px rgba(2, 6, 23, 0.34);
}
.key-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 7px 10px;
  padding: 9px 16px;
  border-bottom: 1px solid rgba(226, 232, 240, 0.95);
  background: linear-gradient(180deg, rgba(248, 250, 252, 0.96), rgba(255, 255, 255, 0.92));
  flex-shrink: 0;
  backdrop-filter: blur(10px);
}
.key-editor.theme-dark .key-header {
  border-bottom-color: rgba(51, 65, 85, 0.95);
  background: linear-gradient(180deg, rgba(17, 24, 39, 0.99), rgba(11, 18, 32, 0.995));
  backdrop-filter: none;
}
.key-meta { display: flex; align-items: center; gap: 7px; min-width: 0; flex: 1 1 360px; flex-wrap: wrap; }
.key-name {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  font-size: 13px;
  font-weight: 600;
  color: var(--surface-text);
  text-align: left;
  border: none;
  max-width: min(100%, 720px);
  white-space: normal;
  word-break: break-all;
  overflow-wrap: anywhere;
  line-height: 1.45;
  cursor: pointer;
  border-radius: var(--radius-md);
  padding: 4px 6px;
  background: transparent;
  transition: background var(--motion-fast) ease, color var(--motion-fast) ease, box-shadow var(--motion-fast) ease, transform var(--motion-fast) ease;
}
.key-name:hover {
  background: var(--ui-hover);
  color: var(--ui-accent);
}
.key-name.copied {
  background: rgba(191, 219, 254, 0.96);
  color: #1d4ed8;
  box-shadow: inset 0 0 0 1px rgba(96, 165, 250, 0.96), 0 0 0 1px rgba(191, 219, 254, 0.52);
  transform: translateY(-1px);
  animation: keyCopyPulse 0.26s ease;
}
.key-editor.theme-dark .key-name.copied {
  background: rgba(30, 64, 175, 0.34);
  color: #dbeafe;
  box-shadow: inset 0 0 0 1px rgba(147, 197, 253, 0.72), 0 0 14px rgba(59, 130, 246, 0.22);
}
.key-name.copied {
  background: rgba(220, 252, 231, 0.95);
  color: #15803d;
  box-shadow: inset 0 0 0 1px rgba(134, 239, 172, 0.92);
}
.type-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 22px;
  height: 22px;
  font-size: 10px;
  padding: 0 8px;
  border-radius: 5px;
  font-weight: 600;
  flex-shrink: 0;
  letter-spacing: 0.04em;
  line-height: 1;
  box-sizing: border-box;
}
.ttl-chip {
  display: inline-flex;
  gap: 4px;
  font-variant-numeric: tabular-nums;
  align-items: center;
  justify-content: center;
  min-height: 22px;
  height: 22px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid rgba(226, 232, 240, 0.96);
  background: rgba(255, 255, 255, 0.88);
  color: #94a3b8;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  cursor: pointer;
  flex-shrink: 0;
  transition: background var(--motion-base) ease, color var(--motion-base) ease, border-color var(--motion-base) ease, transform var(--motion-base) ease;
}
.ttl-chip:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.readonly-chip {
  font-size: 11px;
  line-height: 1;
  cursor: default;
}
.readonly-banner {
  margin: 0 12px 8px;
  padding: 7px 12px;
  border-radius: 10px;
  border: 1px solid rgba(251, 191, 36, 0.55);
  background: rgba(254, 243, 199, 0.6);
  color: #92400e;
  font-size: 12px;
}
.key-editor.theme-dark .readonly-banner {
  border-color: rgba(217, 119, 6, 0.6);
  background: rgba(120, 53, 15, 0.32);
  color: #fcd34d;
}
.key-editor.theme-dark .ttl-chip {
  border-color: rgba(71, 85, 105, 0.96);
  background: rgba(11, 18, 32, 0.98);
  color: #94a3b8;
}
.ttl-chip.active {
  color: #c2410c;
  background: rgba(255, 247, 237, 0.96);
  border-color: rgba(253, 186, 116, 0.92);
}
.ttl-chip.permanent { color: var(--ui-secondary); }
.ttl-chip.missing {
  color: #b91c1c;
  background: rgba(255, 241, 242, 0.9);
  border-color: rgba(254, 202, 202, 0.9);
}
.ttl-chip:hover {
  transform: translateY(-1px);
  border-color: rgba(148, 163, 184, 0.96);
}
.key-editor.theme-dark .ttl-chip.active {
  color: #fdba74;
  background: rgba(124, 45, 18, 0.28);
  border-color: rgba(251, 146, 60, 0.34);
}
.key-editor.theme-dark .ttl-chip.missing {
  color: #fda4af;
  background: rgba(127, 29, 29, 0.24);
  border-color: rgba(248, 113, 113, 0.28);
}
.ttl-popover {
  position: fixed;
  z-index: 10020;
  border-radius: var(--radius-lg);
  border: 1px solid rgba(203, 213, 225, 0.96);
  background: rgba(255, 255, 255, 0.98);
  box-shadow: 0 18px 36px rgba(148, 163, 184, 0.22);
  backdrop-filter: blur(10px);
}
.ttl-popover.theme-dark {
  border-color: rgba(51, 65, 85, 0.96);
  background: rgba(15, 23, 42, 0.98);
  box-shadow: 0 18px 36px rgba(2, 6, 23, 0.42);
}
.key-actions {
  display: flex;
  gap: 5px;
  flex-shrink: 0;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.btn-tiny,
.btn-sm {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 30px;
  height: 30px;
  width: 56px;
  min-width: 56px;
  padding: 0;
  border: 1px solid rgba(203, 213, 225, 0.96);
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: 12px;
  line-height: 1;
  background: rgba(255, 255, 255, 0.96);
  color: #475569;
  font-weight: 600;
  box-sizing: border-box;
  transition: background var(--motion-base) ease, border-color var(--motion-base) ease, color var(--motion-base) ease, transform var(--motion-base) ease;
}
.key-editor.theme-dark .btn-tiny,
.key-editor.theme-dark .btn-sm,
.key-editor.theme-dark .btn-xs {
  border-color: rgba(71, 85, 105, 0.96);
  background: rgba(11, 18, 32, 0.98);
  color: #cbd5e1;
}
.key-editor.theme-dark .btn-tiny:hover,
.key-editor.theme-dark .btn-sm:hover,
.key-editor.theme-dark .btn-xs:hover {
  background: rgba(30, 41, 59, 0.96);
  border-color: rgba(96, 165, 250, 0.34);
  color: #e2e8f0;
}
.icon-btn {
  font-size: 0;
}
.key-actions .top-action-btn,
:deep(.key-actions .header-action-delete),
:deep(.key-actions .header-action-delete > .btn-tiny) {
  width: 32px;
  min-width: 32px;
  height: 30px;
  min-height: 30px;
  padding: 0;
  border-radius: 7px;
  flex: 0 0 32px;
}
.key-editor .key-header .key-actions .top-action-btn,
.key-header :deep(.key-actions .header-action-delete > .btn-tiny.danger) {
  color: var(--ui-secondary);
  border-color: transparent;
  background: transparent;
  box-shadow: none;
  transform: none;
}
.key-editor .key-header .key-actions .top-action-btn:hover:enabled {
  color: var(--ui-accent);
  background: var(--ui-hover);
}
.key-header :deep(.key-actions .header-action-delete > .btn-tiny.danger:hover) {
  background: var(--ui-danger-bg);
  color: var(--ui-danger);
}
.key-header :deep(.key-actions .header-action-delete > .btn-tiny.danger.danger-confirm) {
  background: #c22936;
  color: white;
}
.key-actions .top-action-btn svg,
:deep(.key-actions .header-action-delete > .btn-tiny.icon-only svg) {
  width: 17px;
  height: 17px;
  display: block;
  overflow: visible;
}
.btn-tiny:hover,
.btn-sm:hover {
  background: #f8fafc;
  border-color: #94a3b8;
  color: #1e293b;
  transform: translateY(-1px);
}
.btn-sm.danger,
.btn-tiny.danger { color: #dc2626; border-color: #fca5a5; }
.btn-sm.danger:hover,
.btn-tiny.danger:hover { background: #dc2626; color: #fff; border-color: #dc2626; }
.btn-confirm-yes {
  color: #16a34a;
  border-color: rgba(34, 197, 94, 0.82);
  background: rgba(240, 253, 244, 0.96);
}
.btn-confirm-yes:hover { background: #16a34a; color: white; }
.btn-confirm-no {
  color: #dc2626;
  border-color: rgba(248, 113, 113, 0.82);
  background: rgba(254, 242, 242, 0.96);
}
.btn-confirm-no:hover { background: #dc2626; color: white; }
.btn-xs {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 26px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid rgba(203, 213, 225, 0.96);
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: 11px;
  line-height: 1;
  background: rgba(255, 255, 255, 0.96);
  color: #475569;
  box-sizing: border-box;
  transition: background var(--motion-base) ease, border-color var(--motion-base) ease, transform var(--motion-base) ease;
}
.btn-xs:hover {
  background: #f8fafc;
  border-color: #94a3b8;
  transform: translateY(-1px);
}
.rename-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 18px;
  background: linear-gradient(180deg, rgba(255, 251, 235, 0.96), rgba(254, 249, 195, 0.72));
  border-bottom: 1px solid rgba(253, 230, 138, 0.96);
  flex-shrink: 0;
}
.key-editor.theme-dark .rename-bar {
  background: linear-gradient(180deg, rgba(17, 24, 39, 0.99), rgba(11, 18, 32, 0.995));
  border-bottom-color: rgba(71, 85, 105, 0.96);
}
.rename-bar input {
  flex: 1;
  max-width: 300px;
  padding: 6px 10px;
  border: 1px solid rgba(203, 213, 225, 0.96);
  border-radius: var(--radius-md);
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  outline: none;
  background: rgba(255, 255, 255, 0.95);
}
.rename-bar input:focus {
  border-color: rgba(96, 165, 250, 0.92);
  box-shadow: 0 0 0 3px rgba(191, 219, 254, 0.32);
}
.key-editor.theme-dark .rename-bar input {
  background: rgba(15, 23, 42, 0.94);
  color: #e2e8f0;
  border-color: rgba(71, 85, 105, 0.96);
}
.rename-msg { font-size: 12px; color: #991b1b; }
.key-editor.theme-dark .rename-msg {
  color: #fca5a5;
}
.key-header,
.key-meta,
.key-actions,
.type-badge,
.ttl-chip,
.btn-tiny,
.btn-sm,
.btn-xs,
.btn-retry,
.rename-bar,
.rename-msg,
.spinner,
.error-icon {
  user-select: none;
  -webkit-user-select: none;
}
.editor-body {
  flex: 1;
  overflow: hidden;
  padding: 14px 12px 0;
  display: flex;
  flex-direction: column;
  position: relative;
}
.refresh-overlay {
  position: absolute;
  inset: 14px 12px 0;
  z-index: 8;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.5), rgba(255, 255, 255, 0.18) 26%, rgba(255, 255, 255, 0.04) 56%, rgba(255, 255, 255, 0));
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 12px;
}
.refresh-overlay-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  border: 1px solid rgba(191, 219, 254, 0.92);
  background: rgba(255, 255, 255, 0.94);
  color: #2563eb;
  box-shadow: 0 10px 22px rgba(191, 219, 254, 0.22);
  font-size: 11px;
  font-weight: 600;
  backdrop-filter: blur(8px);
}
.refresh-spinner {
  width: 14px;
  height: 14px;
  border-width: 2px;
  flex-shrink: 0;
}
.key-editor.theme-dark .refresh-overlay {
  background: linear-gradient(180deg, rgba(15, 23, 42, 0.48), rgba(15, 23, 42, 0.16) 26%, rgba(15, 23, 42, 0.04) 56%, rgba(15, 23, 42, 0));
}
.key-editor.theme-dark .refresh-overlay-chip {
  border-color: rgba(71, 85, 105, 0.96);
  background: rgba(15, 23, 42, 0.92);
  color: #93c5fd;
  box-shadow: 0 12px 24px rgba(2, 6, 23, 0.34);
  backdrop-filter: none;
}
@keyframes keyCopyPulse {
  0% {
    transform: translateY(0) scale(1);
  }
  50% {
    transform: translateY(-1px) scale(1.012);
  }
  100% {
    transform: translateY(-1px) scale(1);
  }
}

</style>
