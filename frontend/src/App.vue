<template>
  <div
    class="app-layout"
    :class="[fontSizeClass, `theme-${settingsStore.themeMode || 'light'}`, settingsStore.themeSkin === 'geek' ? 'skin-geek' : '']"
  >
    <header v-if="macTitleBar" class="window-titlebar" @dblclick="zoomWindow">
      <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true">
        <path d="M1 14l9 4 9-4-3-1.4L10 15.3 4 12.6Z" fill="currentColor" opacity=".6" />
        <path d="M1 10l9 4 9-4-3-1.4L10 11.3 4 8.6Z" fill="currentColor" opacity=".8" />
        <path d="M1 6l9 4 9-4-9-4Z" fill="currentColor" />
      </svg>
      LiteRedis
    </header>
    <Sidebar :theme-mode="settingsStore.themeMode || 'light'" />
    <MainContent />
    <OperationTasks />
    <ConfirmationDialog />
    <aside v-if="uncertainWrites.length" class="write-warning" role="alert">
      <div>{{ t('reliability.outcomeUnknown') }}</div>
      <div v-for="write in uncertainWrites" :key="write.scope">
        {{ write.method }} · {{ write.key ?? write.connID }}
        <pre v-if="write.detail">{{ write.detail }}</pre>
        <button @click="acknowledgeUnknown(write.scope)">{{ t('reliability.verifiedWrite') }}</button>
      </div>
    </aside>
    <ConnectionManager
      v-if="showConnManager"
      :initial-connection="connManagerInitialConnection"
      @close="showConnManager = false"
    />
    <SettingsModal v-if="showSettings" @close="showSettings = false" />
    <DiagnosticsModal v-if="showDiagnostics" @close="showDiagnostics = false" />
    <CommandPalette v-if="showPalette" @close="showPalette = false" />
    <WelcomeWizard
      v-if="showWelcome"
      @skip="dismissWelcome(false)"
      @create="dismissWelcome(true)"
    />
    <WhatsNewModal
      v-if="showWhatsNew"
      :version="whatsNew.version"
      :body="getLocalReleaseNotes(whatsNew.version, lang)?.body || whatsNew.body"
      :url="whatsNew.url"
      @close="closeWhatsNew"
    />
    <Teleport to="body">
      <!-- 护眼模式：整屏叠一层淡绿，把所有白底面板统一压成柔和的绿调 -->
      <div v-if="settingsStore.themeMode === 'green'" class="theme-tint" aria-hidden="true" />
    </Teleport>

    <Teleport to="body">
      <Transition name="app-toast">
        <div
          v-if="connectionsStore.globalToast"
          class="app-toast"
          :class="[connectionsStore.globalToastOk ? 'ok' : 'err', `theme-${settingsStore.themeMode || 'light'}`]"
        >
          {{ connectionsStore.globalToast }}
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, ref, provide, watch } from 'vue'
import { installGlobalShortcuts } from './utils/shortcuts.js'
import { useWindowTitleBar } from './utils/windowTitleBar.js'
import Sidebar from './components/layout/Sidebar.vue'
import MainContent from './components/layout/MainContent.vue'
import ConnectionManager from './components/connections/ConnectionManager.vue'
import WhatsNewModal from './components/common/WhatsNewModal.vue'
import WelcomeWizard from './components/common/WelcomeWizard.vue'
import CommandPalette from './components/common/CommandPalette.vue'
import SettingsModal from './components/settings/SettingsModal.vue'
import DiagnosticsModal from './components/settings/DiagnosticsModal.vue'
import { useConnectionsStore } from './stores/connections.js'
import { useSSHProfilesStore } from './stores/sshProfiles.js'
import { useSettingsStore } from './stores/settings.js'
import { useUpdateStore } from './stores/update.js'
import { useWorkspaceStore } from './stores/workspace.js'
import { getAppVersion, getReleaseNotes, markVersionSeen, completeOnboarding, closeApp, frontendReady } from './api/wails.js'
import { EventsOn } from '../wailsjs/runtime/runtime.js'
import { confirmDiscardEdits, hasUnsavedEdits, hasSavingEdits } from './utils/editSafety.js'
import OperationTasks from './components/common/OperationTasks.vue'
import ConfirmationDialog from './components/common/ConfirmationDialog.vue'
import { askConfirmation, confirmation } from './utils/confirm.js'
import { uncertainWrites, acknowledgeWrite } from './utils/writeSafety.js'
import { useI18n } from './i18n/index.js'
import { getLocalReleaseNotes } from './utils/releaseNotes.js'

const connectionsStore = useConnectionsStore()
const sshProfilesStore = useSSHProfilesStore()
const settingsStore = useSettingsStore()
const { macTitleBar, zoomWindow } = useWindowTitleBar(settingsStore)
const updateStore = useUpdateStore()
const workspaceStore = useWorkspaceStore()
const { t, lang } = useI18n()

function localAPIConfig() {
  return [settingsStore.localApiEnabled, settingsStore.localApiPort, settingsStore.localApiRedisEnabled, settingsStore.localApiAuthDisabled].join(':')
}

async function refreshSharedConfig() {
  const before = localAPIConfig()
  await Promise.all([settingsStore.load(), sshProfilesStore.load(true), connectionsStore.loadConnections(true)])
  if (before !== localAPIConfig() && connectionsStore.globalToastOk) {
    connectionsStore.showGlobalToast(lang.value === 'en'
      ? 'Local API settings changed. Save settings here to apply them to this instance.'
      : '本地 API 设置已变更。如需应用到本实例，请在本窗口重新保存设置。', false)
  }
}

async function acknowledgeUnknown(scope) {
  if (await askConfirmation(t('reliability.verifyWriteConfirm'))) acknowledgeWrite(scope)
}
let disposeCloseRequest = null
let disposeCloseKeyRequest = null
let closeRequested = false
async function requestCloseApp() {
  if (closeRequested || confirmation.value) return
  closeRequested = true
  try {
    // Saved connection profiles and the active tab do not imply a live Redis.
    // Keep in-flight saves protected even if heartbeat marked it disconnected.
    const applyingUpdate = updateStore.restarting || updateStore.readyToRestart
    const dirty = hasUnsavedEdits()
    if (connectionsStore.connectedIds.size === 0 && !hasSavingEdits() && !((applyingUpdate || workspaceStore.activeConfigInvalidated) && dirty)) {
      await closeApp()
      return true
    }
    const message = t(dirty ? 'reliability.quitDraftDescription' : 'reliability.quitDescription')
    const dialog = {
      title: t(applyingUpdate ? 'settings.restartConfirm' : 'reliability.quitConfirm'),
      acceptLabel: t(dirty ? 'reliability.discardAndQuit' : 'reliability.quitAction'),
      cancelLabel: t('reliability.keepWorking'),
      kind: 'quit',
      danger: dirty,
    }
    if (await confirmDiscardEdits({ alwaysConfirm: true, message, dialog })) {
      await closeApp()
      return true
    }
  } finally { closeRequested = false }
}
// The settings panel can close during download. Keep its restart guard here,
// where normal quit requests and in-flight editor saves are also handled.
watch(() => updateStore.restarting, async (restarting) => {
  if (!restarting) return
  let approved = false
  try {
    approved = await requestCloseApp()
  } catch (error) {
    updateStore.deferRestart()
    updateStore.setMessage(error?.message || t('settings.restartFailed'), false)
    return
  }
  if (!approved) updateStore.deferRestart()
})
function requestCloseKey() {
  if (closeRequested || confirmation.value) return
  void workspaceStore.closeCurrentKey()
}
function preventUnsavedUnload(event) {
  if (hasUnsavedEdits()) { event.preventDefault(); event.returnValue = '' }
}

const showConnManager = ref(false)
const showSettings = ref(false)
// 诊断面板放在最外层，设置面板和命令面板都能直接打开
const showDiagnostics = ref(false)
const connManagerInitialConnection = ref(null)
const fontSizeClass = computed(() => `font-${settingsStore.fontSizeLevel || 'small'}`)

provide('openConnManager', (connection = null) => {
  connManagerInitialConnection.value = connection
  showConnManager.value = true
})
provide('openSettings', () => { showSettings.value = true })
provide('openDiagnostics', () => { showDiagnostics.value = true })

// ---- 每个版本第一次打开时提示「更新内容」 ----
const showWhatsNew = ref(false)
const whatsNew = ref({ version: '', body: '', url: '' })

// 版本号归一化：去掉前缀 v，便于和 changelog 里的 key 对应
function notesKey(version) {
  return String(version || '').replace(/^v/i, '').trim()
}

async function maybeShowWhatsNew() {
  let version = ''
  try {
    version = String((await getAppVersion()) || '').trim()
  } catch (e) {
    return
  }
  // 开发版（编译期 AppVersion 为 dev）：每次启动都弹，方便确认文案和样式
  if (!version || version.toLowerCase() === 'dev') {
    const body = getLocalReleaseNotes(version, lang.value)?.body
    if (!body) return
    whatsNew.value = { version: '', body, url: '' }
    showWhatsNew.value = true
    return
  }
  if (settingsStore.lastSeenVersion === version) return
  // 本地 changelog 优先，不受网络与 GitHub 限流影响
  const localNotes = getLocalReleaseNotes(version, lang.value)
  if (localNotes) {
    whatsNew.value = {
      version: notesKey(version),
      body: localNotes.body,
      url: localNotes.url,
    }
    showWhatsNew.value = true
    return
  }
  try {
    const notes = await getReleaseNotes(version)
    // 拉不到说明就什么都不做，也不标记版本，下次启动继续尝试
    if (!notes || !notes.found || !String(notes.body || '').trim()) return
    whatsNew.value = { version, body: notes.body, url: notes.url || '' }
    showWhatsNew.value = true
  } catch (e) {
    // 静默失败，不打扰用户
  }
}

async function closeWhatsNew() {
  showWhatsNew.value = false
  const version = whatsNew.value.version
  // 开发预览不记录，下次启动继续弹
  if (!version) return
  try {
    await markVersionSeen(version)
    settingsStore.lastSeenVersion = version
  } catch (e) {
    // 写失败最多下次再弹一次，不影响使用
  }
}

function openDiagnostics() {
  showDiagnostics.value = true
}

// ---- Cmd/Ctrl+K 命令面板 ----
const showPalette = ref(false)
function togglePalette() {
  showPalette.value = !showPalette.value
}
provide('openPalette', togglePalette)

// ---- 首次使用向导（只在完全没有连接时出现，看过/跳过都不再弹） ----
const showWelcome = ref(false)

async function maybeShowWelcome() {
  if (settingsStore.onboardingDone) return false
  if ((connectionsStore.connections || []).length > 0) {
    // 已有连接说明是老用户，直接标记已看过，避免以后删空连接又弹出来
    try { await completeOnboarding() } catch (e) {}
    settingsStore.onboardingDone = true
    return false
  }
  showWelcome.value = true
  return true
}

async function dismissWelcome(openCreate) {
  showWelcome.value = false
  try {
    await completeOnboarding()
    settingsStore.onboardingDone = true
  } catch (e) {}
  if (openCreate) showConnManager.value = true
}

onMounted(async () => {
  disposeCloseRequest = EventsOn('app:close-request', requestCloseApp)
  disposeCloseKeyRequest = EventsOn('app:close-key', requestCloseKey)
  void frontendReady()
  window.addEventListener('literedis:quit', requestCloseApp)
  window.addEventListener('literedis:close-key', requestCloseKey)
  window.addEventListener('beforeunload', preventUnsavedUnload)
  // Cmd/Ctrl+R 刷新当前 key，Esc 关闭最上层浮层
  installGlobalShortcuts()
  await Promise.all([connectionsStore.loadConnections(), settingsStore.load()])
  window.addEventListener('focus', refreshSharedConfig)
  // 屏蔽原生右键菜单（输入框/可编辑区域保留，编辑器行首的自定义菜单另行处理）
  document.addEventListener('contextmenu', suppressContextMenu)
  window.addEventListener('literedis:command-palette', togglePalette)
  window.addEventListener('literedis:open-diagnostics', openDiagnostics)
  // 新用户先看引导；已经弹过引导就不再叠加「更新内容」弹窗
  const welcomed = await maybeShowWelcome()
  if (!welcomed) maybeShowWhatsNew()
})

function suppressContextMenu(e) {
  const target = e.target
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
    return
  }
  e.preventDefault()
}

onBeforeUnmount(() => {
  window.removeEventListener('focus', refreshSharedConfig)
  if (typeof disposeCloseRequest === 'function') disposeCloseRequest()
  if (typeof disposeCloseKeyRequest === 'function') disposeCloseKeyRequest()
  window.removeEventListener('literedis:quit', requestCloseApp)
  window.removeEventListener('literedis:close-key', requestCloseKey)
  window.removeEventListener('beforeunload', preventUnsavedUnload)
  document.removeEventListener('contextmenu', suppressContextMenu)
  window.removeEventListener('literedis:command-palette', togglePalette)
  window.removeEventListener('literedis:open-diagnostics', openDiagnostics)
})

let toastTimer = null
watch(() => connectionsStore.globalToast, (message) => {
  if (toastTimer) {
    clearTimeout(toastTimer)
    toastTimer = null
  }
  if (message) {
    toastTimer = setTimeout(() => {
      connectionsStore.clearGlobalToast()
      toastTimer = null
    }, 2600)
  }
})

onBeforeUnmount(() => {
  if (toastTimer) {
    clearTimeout(toastTimer)
    toastTimer = null
  }
})
</script>

<style>
.write-warning { position: fixed; top: calc(var(--titlebar-height) + 8px); left: 28%; right: 16px; z-index: 1100; padding: 10px; max-height: 25vh; overflow: auto; overflow-wrap: anywhere; background: #fffbeb; color: #92400e; border: 1px solid #f59e0b; border-radius: 6px; font-size: 12px; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: 'HarmonyOS Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; }
:root { --titlebar-height: 0px; }
html.mac-titlebar { --titlebar-height: 32px; }
/* The native traffic lights and this transparent drag target float over the
   columns. Only their contents are inset, so each surface reaches the top. */
.window-titlebar {
  --wails-draggable: drag;
  position: absolute;
  inset: 0 0 auto;
  z-index: 15;
  height: var(--titlebar-height);
  display: flex;
  align-items: center;
  gap: 5px;
  padding-left: 88px;
  font-size: var(--ui-font-title);
  font-weight: 600;
  letter-spacing: -.2px;
  color: var(--app-text);
  cursor: default;
  user-select: none;
  -webkit-user-select: none;
}
.window-titlebar svg { color: #dc4640; pointer-events: none; }
.theme-dark .window-titlebar svg { color: #ff8078; }
.skin-geek .window-titlebar svg { color: #60a5fa; }
.app-layout {
  --ui-font-title: 13px;
  --ui-font-body: 12px;
  --ui-font-caption: 11px;
  --ui-font-badge: 10px;
  --app-shell-gap: 6px;
  --app-shell-inner-gap: 2px;
  --app-panel-radius: 12px;
  --app-text: #0f172a;
  --app-muted: #64748b;
  --app-panel-border: var(--surface-border);
  --app-panel-bg: var(--surface-raised);
  --app-sidebar-bg: var(--surface-chrome);
  position: relative;
  display: flex;
  height: 100vh;
  min-width: 1220px;
  min-height: 720px;
  overflow: hidden;
  background: var(--surface-base);
  color: var(--app-text);
}
.app-layout.theme-dark {
  --app-text: #e2e8f0;
  --app-muted: #a8b6c9;
  --app-panel-border: var(--surface-border);
  --app-panel-bg: var(--surface-raised);
  --app-sidebar-bg: var(--surface-chrome);
  background: var(--surface-base);
}
/* 极客主题：暗色为底，整站色相转到磷光绿，配等宽字体 + CRT 扫描线 */
html.skin-geek {
  filter: hue-rotate(-78deg) saturate(1.4) contrast(1.05) brightness(1.02);
}
html.skin-geek body,
html.skin-geek .app-layout,
html.skin-geek button,
html.skin-geek input,
html.skin-geek select,
html.skin-geek textarea {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace !important;
}
html.skin-geek body {
  text-shadow: 0 0 7px rgba(34, 197, 94, 0.22);
}
/* 个别固定色（主题按钮的琥珀色、连接头像的彩色底）在极客皮肤里统一压成绿色 */
html.skin-geek .sidebar .btn-icon.btn-theme {
  color: #60a5fa !important;
}
html.skin-geek .sidebar .btn-icon.btn-theme:hover {
  color: #93c5fd !important;
  background: rgba(96, 165, 250, 0.14) !important;
}
html.skin-geek .sidebar .conn-avatar {
  background: rgba(96, 165, 250, 0.16) !important;
  color: #bfdbfe !important;
}
/* 硬编码的绿色（连接状态点）经色相旋转会变黄，这里反向补偿 */
html.skin-geek .sidebar .conn-dot.connected {
  background: #3b82f6 !important;
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.25) !important;
}
html.skin-geek::after {
  content: '';
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 99999;
  background: repeating-linear-gradient(
    0deg,
    rgba(0, 0, 0, 0.12) 0px,
    rgba(0, 0, 0, 0.12) 1px,
    transparent 1px,
    transparent 3px
  );
}
.app-layout.theme-green {
  --app-text: #2c3a24;
  --app-muted: #6d7c4f;
  --app-panel-border: rgba(199, 213, 164, 0.94);
  --app-panel-bg: rgba(253, 255, 246, 0.96);
  --app-sidebar-bg: linear-gradient(180deg, rgba(245, 250, 234, 0.98), rgba(236, 244, 218, 0.98));
  /* 底色比面板更深一档，乘上叠层之后才能看出层次 */
  background:
    radial-gradient(circle at top left, rgba(210, 230, 172, 0.72), transparent 36%),
    radial-gradient(circle at right 18%, rgba(222, 237, 187, 0.6), transparent 30%),
    linear-gradient(180deg, #eaf3d8 0%, #dbe9c4 100%);
}
/* macOS: use a continuous sidebar, key list and editor instead of three
   bordered cards under a separate caption. The split follows panel resizing. */
.mac-titlebar .app-layout {
  --app-shell-gap: 0px;
  --app-shell-inner-gap: 0px;
  --app-panel-radius: 0px;
  --app-sidebar-bg: #eaf0f7;
  --key-list-bg: var(--surface-chrome);
}
.mac-titlebar .app-layout.theme-dark { --app-sidebar-bg: #141e2d; }
.mac-titlebar .app-layout.theme-green {
  --app-sidebar-bg: #e6f0d2;
  --key-list-bg: #f2f8e8;
  --app-panel-bg: #fdfff6;
}
.mac-titlebar .app-layout .sidebar,
.mac-titlebar .app-layout .main-content .key-tree-panel,
.mac-titlebar .app-layout .main-content .key-editor-panel {
  padding-top: var(--titlebar-height);
  border: 0;
  box-shadow: none;
}
.mac-titlebar .app-layout .sidebar { border-right: 1px solid var(--app-panel-border); }
.mac-titlebar .sidebar.collapsed { width: 80px; min-width: 80px; }
.mac-titlebar .app-layout .main-content .key-tree-panel { --app-panel-bg: var(--key-list-bg); }
.mac-titlebar .app-layout .key-tree .key-search-bar,
.mac-titlebar .app-layout .key-editor .key-header {
  background: var(--app-panel-bg);
  border-bottom-color: var(--app-panel-border);
  padding-top: 6px;
}
.mac-titlebar .main-content .resizer {
  margin: 0;
  border-radius: 0;
  background: linear-gradient(to right, var(--app-panel-border) 1px, var(--app-panel-bg) 1px);
}
.mac-titlebar .main-content .resizer:hover,
.mac-titlebar .main-content.is-resizing .resizer { background: #60a5fa; }
.mac-titlebar .editor-watermark-layer { top: var(--titlebar-height); }
/* 护眼模式的淡绿叠层：只影响颜色，不吃事件 */
.theme-tint {
  position: fixed;
  inset: 0;
  z-index: 99999;
  pointer-events: none;
  mix-blend-mode: multiply;
  background: rgba(224, 237, 191, 0.48);
}
.app-layout.font-medium {
  --ui-font-title: 14px;
  --ui-font-body: 13px;
  --ui-font-caption: 12px;
  --ui-font-badge: 11px;
}
.app-layout.font-large {
  --ui-font-title: 15px;
  --ui-font-body: 14px;
  --ui-font-caption: 13px;
  --ui-font-badge: 12px;
}
.app-layout,
.app-layout input,
.app-layout select,
.app-layout textarea,
.app-layout button {
  font-size: var(--ui-font-body);
}
.app-layout .settings-header,
.app-layout .cm-title,
.app-layout .key-name,
.app-layout .conn-name,
.app-layout .node-row,
.app-layout .label-text,
.app-layout h3,
.app-layout .cluster-empty-title {
  font-size: var(--ui-font-title) !important;
}
.app-layout .label-hint,
.app-layout .unit,
.app-layout .conn-host,
.app-layout .keep-label,
.app-layout .cluster-hint,
.app-layout .ttl-info,
.app-layout .btn-sm,
.app-layout .btn-xs,
.app-layout .btn-tiny,
.app-layout .btn-retry,
.app-layout .count,
.app-layout .rename-msg,
.app-layout .section-tip,
.app-layout .section-status,
.app-layout .entry-id,
.app-layout .field-key,
.app-layout .field-val,
.app-layout .val-ellipsis,
.app-layout .db-label,
.app-layout .key-count {
  font-size: var(--ui-font-caption) !important;
}
.app-layout .type-badge,
.app-layout .ttl-badge,
.app-layout .sort-icon,
.app-layout .node-count,
.app-layout .expand-icon,
.app-layout .group-arrow,
.app-layout .num-cell,
.app-layout .idx-badge,
.app-layout .num-badge,
.app-layout .section-title,
.app-layout .connecting-inline,
.app-layout .group-count {
  font-size: var(--ui-font-badge) !important;
}
.app-toast {
  position: fixed;
  top: calc(var(--titlebar-height) + 18px);
  left: 50%;
  transform: translateX(-50%);
  /* 浮在最上层：面板/弹窗里触发的提示也要能看见 */
  z-index: 12100;
  padding: 10px 14px;
  border-radius: 11px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.01em;
  box-shadow: 0 14px 32px rgba(15, 23, 42, 0.14);
  backdrop-filter: blur(14px);
  border: 1px solid transparent;
  max-width: min(520px, calc(100vw - 24px));
  word-break: break-word;
  transform-origin: top center;
}
.app-toast.ok {
  background: linear-gradient(135deg, rgba(240, 253, 244, 0.98), rgba(220, 252, 231, 0.96));
  color: #166534;
  border-color: rgba(110, 231, 183, 0.92);
  box-shadow: 0 14px 28px rgba(34, 197, 94, 0.16), 0 0 0 1px rgba(255, 255, 255, 0.35) inset;
  animation: appToastSuccessPulse 0.42s ease-out;
}
.app-toast.err {
  background: linear-gradient(135deg, rgba(255, 241, 242, 0.98), rgba(255, 228, 230, 0.96));
  color: #991b1b;
  border-color: rgba(253, 164, 175, 0.9);
  box-shadow: 0 14px 28px rgba(239, 68, 68, 0.12), 0 0 0 1px rgba(255, 255, 255, 0.3) inset;
}
.app-toast.theme-dark.ok {
  background: linear-gradient(135deg, rgba(9, 59, 44, 0.94), rgba(13, 78, 58, 0.92));
  color: #d1fae5;
  border-color: rgba(52, 211, 153, 0.5);
  box-shadow: 0 16px 34px rgba(5, 150, 105, 0.22), 0 0 0 1px rgba(167, 243, 208, 0.08) inset;
}
.app-toast.theme-dark.err {
  background: linear-gradient(135deg, rgba(76, 20, 27, 0.94), rgba(101, 26, 37, 0.92));
  color: #fee2e2;
  border-color: rgba(251, 113, 133, 0.42);
  box-shadow: 0 16px 34px rgba(190, 24, 93, 0.18), 0 0 0 1px rgba(255, 228, 230, 0.06) inset;
}
.app-toast-enter-active,
.app-toast-leave-active {
  transition: opacity var(--motion-slow) ease, transform var(--motion-slow) ease, filter var(--motion-slow) ease;
}
.app-toast-enter-from,
.app-toast-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(-10px) scale(0.97);
  filter: blur(3px);
}

@keyframes appToastSuccessPulse {
  0% {
    transform: translateX(-50%) translateY(-3px) scale(0.985);
  }

  58% {
    transform: translateX(-50%) translateY(0) scale(1.018);
  }

  100% {
    transform: translateX(-50%) translateY(0) scale(1);
  }
}
body {
  background: #edf3f9;
}
body[data-theme='dark'] {
  background: #0b1220;
  color: #e2e8f0;
}
body[data-theme='green'] {
  background: #edf4da;
  color: #2c3a24;
}
</style>
