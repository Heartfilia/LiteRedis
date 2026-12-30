<template>
  <Teleport to="body">
    <div class="overview-backdrop" :class="`theme-${settingsStore.themeMode || 'light'}`" @mousedown="queueConsoleRefocus">
      <div class="overview-card">
        <div class="overview-header">
          <div class="overview-title-wrap">
            <div class="overview-title"><UiIcon name="console" :size="18" /><span :title="connectionName">{{ connectionName }}</span></div>
            <div class="overview-subtitle">{{ overview ? `${overview.host}:${overview.port}` : '' }}</div>
          </div>
          <button class="overview-close" :aria-label="t('keyEditor.close')" @click="closeConsole">✕</button>
        </div>

        <div class="overview-body">
          <div v-if="loading && !overview" class="overview-state">{{ t('keyEditor.loading') }}</div>
          <div v-else-if="error && !overview" class="overview-state error">{{ error }}</div>
          <template v-else>
            <div class="metrics-grid">
              <div class="metric-card">
                <span class="metric-label">{{ t('sidebar.redisVersion') }}</span>
                <span class="metric-value">{{ overview?.redis_version || '-' }}</span>
              </div>
              <div class="metric-card">
                <span class="metric-label">{{ t('sidebar.redisRole') }}</span>
                <span class="metric-value">{{ overview?.role || '-' }}</span>
              </div>
              <div class="metric-card">
                <span class="metric-label">{{ t('sidebar.connectedClients') }}</span>
                <span class="metric-value">{{ overview?.connected_clients ?? '-' }}</span>
              </div>
              <div class="metric-card">
                <span class="metric-label">{{ t('sidebar.instantOps') }}</span>
                <span class="metric-value">{{ overview?.instant_ops_per_sec ?? '-' }}</span>
              </div>
              <div class="metric-card">
                <span class="metric-label">{{ t('sidebar.totalKeys') }}</span>
                <span class="metric-value">{{ displayTotalKeys }}</span>
              </div>
              <div class="metric-card">
                <span class="metric-label">{{ t('sidebar.usedMemory') }}</span>
                <span class="metric-value">{{ overview?.used_memory || '-' }}</span>
              </div>
              <div class="metric-card">
                <span class="metric-label">{{ t('sidebar.currentDb') }}</span>
                <span class="metric-value">DB {{ effectiveDB }}</span>
              </div>
              <div class="metric-card">
                <span class="metric-label">{{ t('sidebar.uptime') }}</span>
                <span class="metric-value">{{ overview?.uptime_human || '-' }}</span>
              </div>
            </div>

            <details class="console-templates"><summary>{{ t('template.title') }}</summary><CommandTemplates :connID="props.connId" :db="overview?.current_db ?? workspaceStore.currentDB" @prepared="prepareTemplate" /></details>
            <div class="console-panel">
              <div class="console-head">
                <div class="console-title">{{ t('sidebar.redisConsole') }}</div>
                <div class="console-tip">{{ t('sidebar.redisConsoleHint') }}</div>
              </div>

              <div
                ref="consoleOutputRef"
                class="console-output"
                @mousedown="handleConsoleMouseDown"
                @scroll="updateSuggestPosition"
              >
                <template v-if="consoleHistory.length">
                  <div
                    v-for="(entry, index) in consoleHistory"
                    :key="`${index}:${entry.command}`"
                    class="console-entry"
                  >
                    <div class="console-line console-command-line">
                      <span class="console-prompt">{{ entry.prompt }}</span>
                      <span class="console-command-text">
                        <span
                          v-for="(token, tokenIndex) in tokenizeCommandLine(entry.command)"
                          :key="tokenIndex"
                          :class="{ 'cmd-name': tokenIndex === 0 }"
                        >{{ token }}</span>
                      </span>
                    </div>
                    <div v-if="entry.meta" class="console-meta">{{ entry.meta }}</div>
                    <div v-if="entry.output" class="console-result" :class="{ error: !entry.success }">{{ entry.output }}</div>
                  </div>
                </template>
                <div v-else class="console-placeholder" />

                <div class="console-line console-live-line">
                  <span class="console-prompt">{{ consolePrompt }}</span>
                  <div class="console-input-wrap">
                    <div v-if="commandHint" class="console-input-overlay" aria-hidden="true">
                      <span class="console-input-overlay-typed">{{ command }}</span>
                      <span class="console-input-overlay-hint">{{ commandHint }}</span>
                    </div>
                    <input
                      ref="consoleInputRef"
                      v-model="command"
                      class="console-input"
                      type="text"
                      spellcheck="false"
                      autocomplete="off"
                      autocapitalize="off"
                      :disabled="running"
                      :placeholder="t('sidebar.redisConsolePlaceholder')"
                      @keydown.enter.prevent="onEnterKey"
                      @keydown.tab.prevent="acceptSuggestion"
                      @keydown.up.prevent="onSuggestUp"
                      @keydown.down.prevent="onSuggestDown"
                      @keydown.esc.prevent="onEscKey"
                    />
                  </div>
                  <span v-if="running" class="console-status">{{ t('settings.checkingUpdate') }}</span>
                </div>

                <Teleport to="body">
                  <div
                    v-if="suggestVisible && suggestPos"
                    class="console-suggest"
                    :style="{ left: suggestPos.left + 'px', top: suggestPos.top + 'px', width: suggestPos.width + 'px' }"
                  >
                    <button
                      v-for="(item, index) in suggestions"
                      :key="item.value"
                      type="button"
                      class="console-suggest-item"
                      :class="{ active: index === suggestIndex }"
                      @mousedown.prevent="useSuggestion(item)"
                      @mouseenter="suggestIndex = index"
                    >
                      <span class="suggest-name">{{ item.value }}</span>
                      <span v-if="item.hint" class="suggest-args">{{ item.hint }}</span>
                    </button>
                  </div>
                </Teleport>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { registerEscapeHandler } from '../../utils/shortcuts.js'
import { REDIS_COMMAND_HINTS, filterCommandNames, suggestArguments, tokenizeCommandLine } from '../../utils/redisCommands.js'
import { executeRedisCommand, executeRedisCommandForce, getConnectionOverview, getCommandHistory, pushCommandHistory } from '../../api/wails.js'
import { confirmDiscardEdits, registerEditorGuard } from '../../utils/editSafety.js'
import { askConfirmation } from '../../utils/confirm.js'
import { confirmProductionOperation } from '../../utils/productionSafety.js'
import { isReadOnlyConsoleCommand } from '../../utils/redisCommandName.js'
import CommandTemplates from './CommandTemplates.vue'
import { useI18n } from '../../i18n/index.js'
import UiIcon from '../common/UiIcon.vue'
import { useSettingsStore } from '../../stores/settings.js'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useConnectionsStore } from '../../stores/connections.js'
import { isConnectionErrorMessage } from '../../utils/connection.js'

const props = defineProps({
  connId: { type: String, required: true },
  connectionName: { type: String, default: '' },
  // 从命令面板「最近命令」进来时，带一条命令直接执行
  initialCommand: { type: String, default: '' },
})

const emit = defineEmits(['close'])

let disposeEscape = null
onMounted(() => { disposeEscape = registerEscapeHandler(closeConsole) })
onBeforeUnmount(() => { if (disposeEscape) disposeEscape() })

const { t } = useI18n()
const settingsStore = useSettingsStore()
const workspaceStore = useWorkspaceStore()
const connectionsStore = useConnectionsStore()

const overview = ref(null)
const loading = ref(false)
const error = ref('')
const command = ref('')
const consoleHistory = ref([])
const commandHistory = ref([])
const historyIndex = ref(-1)
const draftCommand = ref('')
const running = ref(false)
const uncertainCommand = ref(false)
const consoleId = Symbol('console')
const unregisterEditor = registerEditorGuard(consoleId, () => ({ dirty: uncertainCommand.value && !!command.value, saving: running.value, discard: () => { command.value = ''; uncertainCommand.value = false } }), consoleId)
onBeforeUnmount(unregisterEditor)
async function closeConsole() { if (await confirmDiscardEdits({ editorId: consoleId })) emit('close') }
const consoleOutputRef = ref(null)
const consoleInputRef = ref(null)
let refreshTimer = null
let refocusTimer = null


const isActiveConnection = computed(() => workspaceStore.activeConnID === props.connId)
const effectiveDB = computed(() => {
  if (isActiveConnection.value) {
    return workspaceStore.currentDB ?? 0
  }
  return overview.value?.current_db ?? 0
})
const displayTotalKeys = computed(() => {
  if (isActiveConnection.value) {
    return workspaceStore.totalKeys ?? 0
  }
  return overview.value?.total_keys ?? '-'
})
const consolePrompt = computed(() => {
  const host = overview.value?.host || 'redis'
  const port = overview.value?.port || 6379
  return `${host}:${port}[${effectiveDB.value}]>`
})
const commandHint = computed(() => {
  const raw = command.value || ''
  const trimmed = raw.trim()
  if (!trimmed) return ''

  const endsWithSpace = /\s$/.test(raw)
  const parts = trimmed.split(/\s+/)
  const commandName = (parts[0] || '').toLowerCase()
  const signature = REDIS_COMMAND_HINTS[commandName]
  if (!signature) return ''

  if (parts.length === 1 && !endsWithSpace) {
    return ''
  }

  const typedArgCount = Math.max(parts.length - 1, 0)
  const remaining = signature.slice(typedArgCount)
  return remaining.join(' ')
})

// —— 命令名补全 ——
const suggestIndex = ref(0)
const suggestDismissed = ref(false)
const suggestPos = ref(null)

// 命令名阶段补命令；进入参数阶段后补子命令 / 关键字
const suggestions = computed(() => {
  const raw = command.value || ''
  if (!raw.trim()) return []
  // 已经敲了空格就说明进入参数阶段，不再推荐命令名
  const commands = /\s$/.test(raw) ? [] : filterCommandNames(raw)
  if (commands.length) {
    return commands.map((name) => ({ value: name.toUpperCase(), hint: signatureText(name) }))
  }
  return suggestArguments(raw).map((item) => ({ value: item.value, hint: item.hint }))
})
const suggestVisible = computed(() => !running.value && !suggestDismissed.value && suggestions.value.length > 0)

function signatureText(name) {
  return (REDIS_COMMAND_HINTS[name] || []).join(' ')
}

function updateSuggestPosition() {
  if (!suggestVisible.value) {
    suggestPos.value = null
    return
  }
  const el = consoleInputRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const height = Math.min(240, suggestions.value.length * 30 + 10)
  const width = Math.max(260, Math.min(420, rect.width + 24))
  suggestPos.value = {
    left: Math.round(Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))),
    top: Math.round(Math.max(12, rect.top - height - 8)),
    width: Math.round(width),
  }
}

// 补全只替换正在输入的那一段：命令名阶段整行，参数阶段只替换最后一个词
function useSuggestion(item) {
  const value = String(item.value || '').toUpperCase()
  const raw = command.value || ''
  // 整行只有命令名（还没敲空格）时才整行替换
  if (!/\s/.test(raw)) {
    command.value = value + ' '
  } else {
    const endsWithSpace = /\s$/.test(raw)
    const head = endsWithSpace ? raw : raw.replace(/\S+$/, '')
    command.value = head + value + ' '
  }
  suggestDismissed.value = true
  suggestIndex.value = 0
  nextTick(() => {
    updateSuggestPosition()
    consoleInputRef.value?.focus()
  })
}

function acceptSuggestion() {
  const item = suggestions.value[suggestIndex.value]
  if (item) useSuggestion(item)
}

function onEnterKey() {
  const highlighted = suggestions.value[suggestIndex.value]
  // 正在输入的这段已经和候选完全一致时，回车直接执行；否则先补全
  const tokens = (command.value || '').trim().split(/\s+/)
  const typing = (tokens[tokens.length - 1] || '').toUpperCase()
  if (suggestVisible.value && highlighted && typing !== highlighted.value.toUpperCase()) {
    useSuggestion(highlighted)
    return
  }
  runCommand()
}

function onSuggestUp() {
  if (suggestVisible.value) {
    const total = suggestions.value.length
    suggestIndex.value = (suggestIndex.value - 1 + total) % total
    return
  }
  showPreviousCommand()
}

function onSuggestDown() {
  if (suggestVisible.value) {
    const total = suggestions.value.length
    suggestIndex.value = (suggestIndex.value + 1) % total
    return
  }
  showNextCommand()
}

function onEscKey() {
  if (suggestVisible.value) {
    suggestDismissed.value = true
    return
  }
  resetHistoryNavigation()
}

watch(command, () => {
  suggestIndex.value = 0
  suggestDismissed.value = false
})
watch(suggestVisible, (visible) => {
  if (!visible) {
    suggestPos.value = null
    return
  }
  nextTick(() => updateSuggestPosition())
})

async function refreshOverview() {
  loading.value = true
  try {
    overview.value = await getConnectionOverview(props.connId)
    connectionsStore.reportConnectionSuccess(props.connId)
    error.value = ''
  } catch (e) {
    const rawMessage = e?.message || String(e)
    const failure = await connectionsStore.reportConnectionFailure(props.connId, rawMessage, 2)
    error.value = failure?.message || rawMessage
    if (failure?.disconnected && workspaceStore.activeConnID === props.connId) {
      workspaceStore.applyConnectionLostState(props.connId, failure.message)
      connectionsStore.showGlobalToast('当前 Redis 连接已断开', false)
    }
  } finally {
    loading.value = false
  }
}

function focusConsoleInput() {
  consoleInputRef.value?.focus()
}

function queueConsoleRefocus(event) {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  if (refocusTimer) clearTimeout(refocusTimer)
  if (
    target.closest('.console-templates') ||
    target.closest('.overview-close') ||
    target.closest('.console-entry') ||
    target.closest('.console-result') ||
    target.closest('.console-command-line') ||
    target.closest('.console-meta')
  ) {
    return
  }

  refocusTimer = window.setTimeout(() => {
    refocusTimer = null
    if (!document.activeElement?.closest('.console-templates')) focusConsoleInput()
  }, 0)
}

function handleConsoleMouseDown(event) {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  if (target.closest('.console-live-line')) {
    return
  }

  // Let text selection inside output entries work normally.
  if (target.closest('.console-entry, .console-placeholder, .console-result, .console-command-line, .console-meta')) {
    return
  }

  focusConsoleInput()
}

async function scrollConsoleToBottom() {
  await nextTick()
  if (consoleOutputRef.value) {
    consoleOutputRef.value.scrollTop = consoleOutputRef.value.scrollHeight
  }
}

async function loadCommandHistory() {
  try {
    const list = await getCommandHistory()
    if (Array.isArray(list)) commandHistory.value = list
  } catch (e) {
    // 读不到就退化成内存历史
  }
}

function rememberCommand(text) {
  const normalized = text.trim()
  if (!normalized) return
  commandHistory.value = [normalized, ...commandHistory.value.filter(item => item !== normalized)].slice(0, 100)
  historyIndex.value = -1
  draftCommand.value = ''
  // 落盘（跨会话保留），失败不影响本次执行
  pushCommandHistory(normalized).catch(() => {})
}

function resetHistoryNavigation() {
  historyIndex.value = -1
  command.value = draftCommand.value
}

function showPreviousCommand() {
  if (!commandHistory.value.length) return
  if (historyIndex.value === -1) {
    draftCommand.value = command.value
  }
  const nextIndex = Math.min(historyIndex.value + 1, commandHistory.value.length - 1)
  historyIndex.value = nextIndex
  command.value = commandHistory.value[nextIndex] || ''
}

function showNextCommand() {
  if (!commandHistory.value.length) return
  const nextIndex = historyIndex.value - 1
  if (nextIndex < 0) {
    resetHistoryNavigation()
    return
  }
  historyIndex.value = nextIndex
  command.value = commandHistory.value[nextIndex] || ''
}

function formatConsoleMeta(result) {
  if (!result) return ''
  const duration = Number.isFinite(result.elapsed_ms) ? `${result.elapsed_ms} ms` : ''
  if (!duration) return ''
  return `(${duration})`
}

function parseSelectTargetDB(text) {
  const trimmed = String(text || '').trim()
  if (!/^select\s+/i.test(trimmed)) return null
  const parts = trimmed.split(/\s+/)
  if (parts.length !== 2 || !/^\d+$/.test(parts[1])) return null
  const db = Number(parts[1])
  return Number.isInteger(db) ? db : null
}

async function prepareTemplate(text) {
  if (running.value) return
  if (command.value.trim() && !await askConfirmation(t('template.replace'))) return
  command.value = text
  await nextTick()
  consoleInputRef.value?.focus?.()
}

async function runCommand() {
  const text = command.value.trim()
  if (!text || running.value) return

  const target = connectionsStore.connections.find(item => item.id === props.connId)
  const targetID = props.connId
  const db = effectiveDB.value
  const currentTarget = () => targetID === props.connId && db === effectiveDB.value &&
    connectionsStore.isConnected(targetID) && !workspaceStore._requestTokens.switchDB &&
    connectionsStore.connections.some(c => c.id === targetID && c.updated_at === target?.updated_at && c.environment === target?.environment)
  // Only a small explicit read-only set bypasses production confirmation.
  const readCommand = isReadOnlyConsoleCommand(text)
  if (!readCommand) {
    running.value = true
    try {
      if (!await confirmProductionOperation(target, db, 'console')) return
      if (!currentTarget()) return
    } finally { running.value = false }
  }
  const promptBeforeRun = consolePrompt.value
  const selectTargetDB = parseSelectTargetDB(text)
  if (selectTargetDB !== null && isActiveConnection.value && !await confirmDiscardEdits()) return
  if (!currentTarget()) return
  rememberCommand(text)
  running.value = true

  try {
    let result = await executeRedisCommand(props.connId, text)
    if (result?.blocked) {
      const confirmed = await askConfirmation(t('sidebar.readOnlyCommandConfirm').replace('{cmd}', text))
      if (!confirmed) {
        consoleHistory.value.push({
          prompt: promptBeforeRun,
          command: text,
          success: false,
          meta: '',
          output: t('keyEditor.readOnlyHint'),
        })
        command.value = ''
        return
      }
      if (!currentTarget()) return
      result = await executeRedisCommandForce(targetID, text)
    }
    let connectionFailureReported = false
    uncertainCommand.value = ['outcome_unknown', 'partial_possible'].includes(result.code)
    if (result.success) {
      connectionsStore.reportConnectionSuccess(props.connId)
    } else if (isConnectionErrorMessage(result.error)) {
      connectionFailureReported = true
      const failure = await connectionsStore.reportConnectionFailure(props.connId, result.error, 2)
      if (failure?.disconnected && workspaceStore.activeConnID === props.connId) {
        workspaceStore.applyConnectionLostState(props.connId, failure.message)
        connectionsStore.showGlobalToast('当前 Redis 连接已断开', false)
      }
    }
    consoleHistory.value.push({
      prompt: promptBeforeRun,
      command: text,
      success: !!result.success,
      meta: formatConsoleMeta(result),
      output: result.success ? (result.output || '(nil)') : `ERR ${result.error || t('keyEditor.failed')}`,
    })
    if (result.success) command.value = ''
    if (result.success && selectTargetDB !== null) {
      if (overview.value) {
        overview.value = {
          ...overview.value,
          current_db: selectTargetDB,
        }
      }
      if (connectionsStore.isConnected(targetID) && db !== selectTargetDB) {
        workspaceStore.applySelectedDB(targetID, selectTargetDB)
      }
    }
    if (!connectionFailureReported) {
      await refreshOverview()
    }
    if (!connectionFailureReported && isActiveConnection.value) {
      await workspaceStore.fetchTotalKeys()
    }
    await scrollConsoleToBottom()
    focusConsoleInput()
  } catch (e) {
    consoleHistory.value.push({
      prompt: promptBeforeRun,
      command: text,
      success: false,
      meta: '',
      output: `ERR ${e?.message || String(e)}`,
    })
    await scrollConsoleToBottom()
    focusConsoleInput()
  } finally {
    running.value = false
  }
}

watch(
  () => workspaceStore.currentDB,
  async (db, prevDb) => {
    if (!isActiveConnection.value || db === prevDb) return
    await refreshOverview()
    await scrollConsoleToBottom()
  }
)

watch(
  () => props.connId,
  async () => {
    consoleHistory.value = []
    historyIndex.value = -1
    loadCommandHistory()
    draftCommand.value = ''
    command.value = ''
    await refreshOverview()
    await scrollConsoleToBottom()
    focusConsoleInput()
  }
)

onMounted(async () => {
  await refreshOverview()
  await loadCommandHistory()
  await scrollConsoleToBottom()
  focusConsoleInput()
  if (props.initialCommand) {
    command.value = props.initialCommand
    await runCommand()
  }
  refreshTimer = setInterval(refreshOverview, 5000)
})

onBeforeUnmount(() => {
  if (refreshTimer) {
    clearInterval(refreshTimer)
    refreshTimer = null
  }
  if (refocusTimer) {
    clearTimeout(refocusTimer)
    refocusTimer = null
  }
})
</script>

<style scoped>
.overview-backdrop {
  position: fixed;
  inset: 0;
  z-index: 12000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.36);
  backdrop-filter: blur(8px);
}

.overview-card {
  width: min(1080px, 96vw);
  max-height: 92vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  border-radius: 20px;
  border: 1px solid rgba(214, 224, 236, 0.84);
  background: rgba(255, 255, 255, 0.98);
  box-shadow: 0 32px 84px rgba(15, 23, 42, 0.22), 0 10px 24px rgba(148, 163, 184, 0.08);
}

.overview-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 18px 14px;
  border-bottom: 1px solid rgba(226, 232, 240, 0.96);
  background: linear-gradient(180deg, rgba(248, 250, 252, 0.98), rgba(255, 255, 255, 0.94));
}

.overview-title {
  font-size: 15px;
  font-weight: 700;
  color: #1e293b;
}

.overview-subtitle {
  margin-top: 3px;
  font-size: 12px;
  color: #64748b;
}

.overview-close {
  width: 30px;
  min-width: 30px;
  height: 30px;
  border: 1px solid rgba(203, 213, 225, 0.96);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.96);
  color: #64748b;
  cursor: pointer;
  transition: background var(--motion-fast) ease, border-color var(--motion-fast) ease, color var(--motion-fast) ease, transform var(--motion-fast) ease;
}
.overview-close:hover {
  background: rgba(248, 250, 252, 0.98);
  border-color: rgba(148, 163, 184, 0.96);
  color: #334155;
  transform: translateY(-1px);
}

.overview-body {
  overflow: auto;
  padding: 16px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.overview-state {
  padding: 16px;
  border-radius: 14px;
  background: rgba(248, 250, 252, 0.92);
  color: #64748b;
}

.overview-state.error {
  background: rgba(255, 241, 242, 0.92);
  color: #b91c1c;
}

.metrics-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.metric-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px;
  border-radius: 16px;
  border: 1px solid rgba(226, 232, 240, 0.84);
  background: linear-gradient(180deg, rgba(248, 250, 252, 0.96), rgba(255, 255, 255, 0.94));
  box-shadow: 0 10px 20px rgba(148, 163, 184, 0.05);
}

.metric-label {
  font-size: 11px;
  color: #64748b;
}

.metric-value {
  font-size: 15px;
  font-weight: 700;
  color: #0f172a;
}

.console-templates { padding: 6px 12px; font-size: 12px; max-height: 45vh; overflow: auto; }
.console-templates summary { cursor: pointer; }
.console-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border-radius: 18px;
  border: 1px solid rgba(226, 232, 240, 0.84);
  background: linear-gradient(180deg, rgba(248, 250, 252, 0.98), rgba(255, 255, 255, 0.96));
  box-shadow: 0 12px 24px rgba(148, 163, 184, 0.06);
}

.console-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.console-title {
  font-size: 13px;
  font-weight: 700;
  color: #1e293b;
}

.console-tip {
  font-size: 11px;
  color: #64748b;
}

.console-output {
  min-height: 360px;
  max-height: 520px;
  overflow: auto;
  padding: 14px 14px 12px;
  border-radius: 14px;
  border: 1px solid rgba(15, 23, 42, 0.04);
  background: #0b1220;
  color: #dbeafe;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
  line-height: 1.6;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  cursor: text;
  user-select: text;
}

.console-entry + .console-entry {
  margin-top: 10px;
}

.console-meta {
  margin-top: 2px;
  padding-left: calc(1ch + 8px);
  color: #64748b;
  font-size: 11px;
}

.console-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.console-command-line {
  align-items: flex-start;
}

.console-live-line {
  margin-top: 8px;
}

.console-prompt {
  flex: 0 0 auto;
  color: #86efac;
  white-space: nowrap;
}

.console-command-text {
  color: #e2e8f0;
  min-width: 0;
  user-select: text;
}

/* 历史里命令名单独上色，一眼能看出执行了什么 */
.console-command-text .cmd-name {
  color: #7dd3fc;
  font-weight: 700;
}

/* 命令名补全下拉 */
.console-suggest {
  position: fixed;
  /* 和命令行一样的等宽字体，Teleport 到 body 后不会继承 */
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  font-size: 12px;
  /* 要盖在连接概览的浮层（12000）之上，但仍低于全局 toast（12100） */
  z-index: 12050;
  max-height: 240px;
  overflow-y: auto;
  padding: 4px;
  border-radius: 10px;
  border: 1px solid rgba(51, 65, 85, 0.92);
  background: rgba(15, 23, 42, 0.985);
  box-shadow: 0 18px 36px rgba(2, 6, 23, 0.45);
}

.console-suggest-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  width: 100%;
  padding: 5px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #dbeafe;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.console-suggest-item.active {
  background: rgba(37, 99, 235, 0.35);
}

.suggest-name {
  flex: 0 0 auto;
  color: #7dd3fc;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.suggest-args {
  flex: 1;
  min-width: 0;
  color: #94a3b8;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.console-input {
  flex: 1;
  min-width: 0;
  height: 24px;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: #f8fafc;
  font: inherit;
  caret-color: #f8fafc;
}

.console-input-wrap {
  flex: 1;
  min-width: 0;
  position: relative;
  display: flex;
  align-items: center;
}

.console-input-overlay {
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  pointer-events: none;
  white-space: pre;
  font: inherit;
  overflow: hidden;
}

.console-input-overlay-typed {
  color: transparent;
}

.console-input-overlay-hint {
  color: #6b7280;
}

.console-input:disabled {
  opacity: 0.92;
}

.console-input::placeholder {
  color: #64748b;
}

.console-result {
  padding-left: calc(1ch + 8px);
  color: #dbeafe;
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
}

.console-result.error {
  color: #fda4af;
}

.console-placeholder {
  color: #94a3b8;
  user-select: text;
}

.console-status {
  flex: 0 0 auto;
  color: #fbbf24;
  font-size: 11px;
  white-space: nowrap;
}

@media (max-width: 900px) {
  .metrics-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.overview-backdrop.theme-dark .overview-card {
  border-color: rgba(51, 65, 85, 0.82);
  background: rgba(15, 23, 42, 0.98);
  box-shadow: 0 34px 86px rgba(2, 6, 23, 0.54), 0 12px 28px rgba(2, 6, 23, 0.22);
}

.overview-backdrop.theme-dark .overview-header {
  border-bottom-color: rgba(51, 65, 85, 0.94);
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.96), rgba(15, 23, 42, 0.94));
}

.overview-backdrop.theme-dark .overview-title,
.overview-backdrop.theme-dark .metric-value,
.overview-backdrop.theme-dark .console-title,
.overview-backdrop.theme-dark .console-command-text {
  color: #e2e8f0;
}

.overview-backdrop.theme-dark .overview-subtitle,
.overview-backdrop.theme-dark .metric-label,
.overview-backdrop.theme-dark .console-tip,
.overview-backdrop.theme-dark .console-placeholder,
.overview-backdrop.theme-dark .console-meta {
  color: #94a3b8;
}

.overview-backdrop.theme-dark .overview-close {
  border-color: rgba(71, 85, 105, 0.96);
  background: rgba(15, 23, 42, 0.94);
  color: #94a3b8;
}

.overview-backdrop.theme-dark .overview-close:hover {
  background: rgba(30, 41, 59, 0.96);
  border-color: rgba(96, 165, 250, 0.28);
  color: #e2e8f0;
}

.overview-backdrop.theme-dark .overview-state {
  background: rgba(30, 41, 59, 0.9);
  color: #cbd5e1;
}

.overview-backdrop.theme-dark .metric-card {
  border-color: rgba(51, 65, 85, 0.82);
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.92), rgba(15, 23, 42, 0.92));
  box-shadow: 0 12px 24px rgba(2, 6, 23, 0.18);
}

.overview-backdrop.theme-dark .console-panel {
  border-color: rgba(51, 65, 85, 0.82);
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.94), rgba(15, 23, 42, 0.96));
  box-shadow: 0 14px 28px rgba(2, 6, 23, 0.2);
}
</style>
