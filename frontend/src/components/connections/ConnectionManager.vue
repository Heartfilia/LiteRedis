<template>
  <Teleport to="body">
    <div class="cm-backdrop" :class="`theme-${settingsStore.themeMode || 'light'}`">
      <div class="cm-card dialog-in">
        <!-- 顶部 header -->
        <div class="cm-header">
          <span class="cm-title"><UiIcon :name="pageMode === 'ssh' ? 'key' : 'connection'" :size="18" />{{ pageMode === 'ssh' ? t('connManager.sshManage') : t('connManager.title') }}</span>
          <div class="cm-header-actions">
            <button class="btn-new btn-mode" :class="{ 'btn-back-redis': pageMode === 'ssh' }" :disabled="sshBusy" @click="switchPage"><span v-if="pageMode === 'ssh'" aria-hidden="true">←</span>{{ pageMode === 'redis' ? t('connManager.sshManage') : t('connManager.redisManage') }}</button>
            <button class="btn-new" :disabled="sshBusy" @click="pageMode === 'redis' ? newConnection() : newSSHProfile()">＋ {{ pageMode === 'redis' ? t('connManager.newConn') : t('connManager.sshCreate') }}</button>
            <button class="btn-close" :aria-label="t('keyEditor.close')" :disabled="sshBusy" @click="requestClose">✕</button>
          </div>
        </div>

        <!-- 主体：左侧分组列表 + 右侧表单 -->
        <div class="cm-body">
          <!-- 左侧连接列表 -->
          <div v-show="pageMode === 'redis'" ref="sidebarRef" class="cm-sidebar" :class="{ 'suppress-hover': suppressHover }">
            <!-- 未分组连接 -->
            <div
              class="cm-group-zone"
              :class="{
                'drag-over': isGroupDropPreview(''),
                'cross-group-preview': isCrossGroupDropPreview(''),
              }"
              @dragover.prevent="onDragOverGroup('', $event)"
              @dragleave="onDragLeaveContainer"
              @drop.prevent="onDropToGroup('', '')"
            >
              <div class="cm-group-label">
                {{ t('connManager.ungrouped') }}
                <span
                  v-if="isGroupDropPreview('')"
                  class="cm-drop-group-hint"
                  :class="{ 'cross-group-preview': isCrossGroupDropPreview('') }"
                >{{ groupDropHint('') }}</span>
              </div>
              <div
                v-for="conn in (groupedConnections[''] || [])"
                :key="conn.id"
                :class="['cm-conn-item', {
                  selected: selectedConn?.id === conn.id,
                  dragging: dragId === conn.id,
                  'drop-before': isItemDropPreview(conn.id, 'before'),
                  'drop-after': isItemDropPreview(conn.id, 'after'),
                  'cross-group-preview': isItemCrossGroupPreview(conn.id),
                }]"
                draggable="true"
                @dragstart="onDragStart(conn.id, $event)"
                @dragend="onDragEnd"
                @dragover.prevent="onDragOverItem('', conn.id, $event)"
                @drop.prevent="onDropToGroup('', conn.id)"
                @click="selectConn(conn)"
                @contextmenu.prevent="showCtxMenu($event, conn)"
              >
                <div v-if="isItemDropPreview(conn.id, 'before')" class="cm-drop-indicator before" />
                <div v-if="isItemDropPreview(conn.id, 'after')" class="cm-drop-indicator after" />
                <span :class="['conn-dot', connectionsStore.isConnected(conn.id) ? 'connected' : 'disconnected']" />
                <EnvironmentBadge :environment="conn.environment" />
                <div class="conn-info">
                  <span class="conn-name">{{ conn.name }}</span>
                  <span class="conn-host">{{ conn.is_cluster ? '[Cluster]' : conn.host + ':' + conn.port }}</span>
                </div>
              </div>
            </div>

            <!-- 命名分组 -->
            <div v-for="(conns, group) in namedGroups" :key="group" class="cm-group-block">
              <div
                class="cm-group-header"
                :class="{
                  'drag-over': isGroupDropPreview(group),
                  'cross-group-preview': isCrossGroupDropPreview(group),
                }"
                @click="toggleGroup(group)"
                @dragover.prevent="onDragOverGroup(group, $event)"
                @dragleave="onDragLeaveContainer"
                @drop.prevent="onDropToGroup(group, '')"
              >
                <span class="arrow">{{ collapsed[group] ? '▶' : '▼' }}</span>
                <span class="gname">{{ group }}</span>
                <span class="gcount">{{ conns.length }}</span>
                <span
                  v-if="isGroupDropPreview(group)"
                  class="cm-drop-group-hint"
                  :class="{ 'cross-group-preview': isCrossGroupDropPreview(group) }"
                >{{ groupDropHint(group) }}</span>
              </div>
              <div v-if="!collapsed[group]" class="cm-group-conns">
                <div
                  v-for="conn in conns"
                  :key="conn.id"
                  :class="['cm-conn-item', {
                    selected: selectedConn?.id === conn.id,
                    dragging: dragId === conn.id,
                    'drop-before': isItemDropPreview(conn.id, 'before'),
                    'drop-after': isItemDropPreview(conn.id, 'after'),
                    'cross-group-preview': isItemCrossGroupPreview(conn.id),
                  }]"
                  draggable="true"
                  @dragstart="onDragStart(conn.id, $event)"
                  @dragend="onDragEnd"
                  @dragover.prevent="onDragOverItem(group, conn.id, $event)"
                  @drop.prevent="onDropToGroup(group, conn.id)"
                  @click="selectConn(conn)"
                  @contextmenu.prevent="showCtxMenu($event, conn)"
                >
                  <div v-if="isItemDropPreview(conn.id, 'before')" class="cm-drop-indicator before" />
                  <div v-if="isItemDropPreview(conn.id, 'after')" class="cm-drop-indicator after" />
                  <span :class="['conn-dot', connectionsStore.isConnected(conn.id) ? 'connected' : 'disconnected']" />
                  <EnvironmentBadge :environment="conn.environment" />
                  <div class="conn-info">
                    <span class="conn-name">{{ conn.name }}</span>
                    <span class="conn-host">{{ conn.is_cluster ? '[Cluster]' : conn.host + ':' + conn.port }}</span>
                  </div>
                </div>
              </div>
            </div>

            <div v-if="connectionsStore.connections.length === 0" class="cm-empty">
              {{ t('connManager.noConnections') }}
            </div>
          </div>

          <!-- 右侧表单 -->
          <div v-show="pageMode === 'redis'" class="cm-form-area">
            <ConnectionForm
              :connection="selectedConn"
              :createdSSHProfileId="createdSSHProfileId"
              @saved="onSaved"
              @cancel="requestClose"
              @create-ssh="openSSHCreate"
            />
          </div>
          <div v-if="pageMode === 'ssh'" class="cm-sidebar ssh-sidebar">
            <div v-if="sshProfilesStore.loading" class="cm-empty">{{ t('connManager.testing') }}</div>
            <div v-if="sshProfilesStore.error" class="cm-empty" role="alert">{{ sshProfilesStore.error }}</div>
            <div v-if="!sshProfilesStore.loading && !sshProfilesStore.profiles.length" class="cm-empty">{{ t('connManager.sshEmpty') }}</div>
            <button v-for="profile in sshProfilesStore.profiles" :key="profile.id" type="button" class="cm-conn-item ssh-account-item" :class="{ selected: selectedSSHProfile?.id === profile.id }" :disabled="sshBusy" @click="selectSSHAccount(profile)">
              <div class="conn-info">
                <span class="conn-name">{{ profile.name }}</span>
                <span class="conn-host">{{ profile.ssh.user }}@{{ profile.ssh.host }}:{{ profile.ssh.port }}</span>
              </div>
            </button>
          </div>
          <div v-show="pageMode === 'ssh'" class="cm-form-area">
            <SSHProfileForm ref="sshFormRef" :key="sshFormKey" :profile="selectedSSHProfile" :return-to-redis="returnToRedis" @busy="sshBusy = $event" @saved="onSSHProfileSaved" @deleted="selectedSSHProfile = null" @return="pageMode = 'redis'; returnToRedis = false" />
          </div>
        </div>
      </div>

      <!-- 右键菜单 -->
      <div
        v-if="ctxMenu.visible"
        class="ctx-menu pop-in"
        :style="{ top: ctxMenu.y + 'px', left: ctxMenu.x + 'px' }"
        @click.stop
      >
        <button type="button" class="ctx-item ctx-copy" :disabled="connectionsStore.duplicatingIds.has(ctxMenu.conn.id)" @click="duplicateConn(ctxMenu.conn)">{{ t('connManager.copyConn') }}</button>
        <div class="ctx-divider" />
        <div class="ctx-section-label">{{ t('connManager.moveToGroup') }}</div>
        <div class="ctx-item" @click="moveToGroup(ctxMenu.conn, '')">（{{ t('connManager.ungrouped') }}）</div>
        <div
          v-for="g in existingGroups"
          :key="g"
          class="ctx-item"
          @click="moveToGroup(ctxMenu.conn, g)"
        >{{ g }}</div>
        <div class="ctx-item" @click="moveToNewGroup(ctxMenu.conn)">{{ t('connManager.newGroup') }}</div>
        <div class="ctx-divider" />
        <div class="ctx-item ctx-danger" @click="deleteConn(ctxMenu.conn)">{{ t('connManager.deleteConn') }}</div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { registerEscapeHandler } from '../../utils/shortcuts.js'
import ConnectionForm from './ConnectionForm.vue'
import UiIcon from '../common/UiIcon.vue'
import EnvironmentBadge from '../common/EnvironmentBadge.vue'
import SSHProfileForm from './SSHProfileForm.vue'
import { useSSHProfilesStore } from '../../stores/sshProfiles.js'
import { useConnectionsStore } from '../../stores/connections.js'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useSettingsStore } from '../../stores/settings.js'
import { useI18n } from '../../i18n/index.js'

const props = defineProps({
  initialConnection: { type: Object, default: null },
})

const emit = defineEmits(['close'])

let disposeEscape = null
onMounted(() => { disposeEscape = registerEscapeHandler(requestClose); sshProfilesStore.load() })
onBeforeUnmount(() => { if (disposeEscape) disposeEscape() })
const connectionsStore = useConnectionsStore()
const workspaceStore = useWorkspaceStore()
const settingsStore = useSettingsStore()
const { t } = useI18n()
const sshProfilesStore = useSSHProfilesStore()
const pageMode = ref('redis')
const selectedSSHProfile = ref(null)
const createdSSHProfileId = ref('')
const returnToRedis = ref(false)
const sshBusy = ref(false)
const sshFormKey = ref(0)
const sshFormRef = ref(null)

async function requestClose() {
  if (!sshBusy.value && await sshFormRef.value?.beforeReplace()) emit('close')
}
async function selectSSHAccount(profile) {
  if (selectedSSHProfile.value === profile) return
  if (await sshFormRef.value?.beforeReplace()) selectedSSHProfile.value = profile
}

function switchPage() {
  closeCtxMenu()
  pageMode.value = pageMode.value === 'redis' ? 'ssh' : 'redis'
  returnToRedis.value = false
}
async function newSSHProfile() {
  if (!await sshFormRef.value?.beforeReplace()) return false
  selectedSSHProfile.value = null
  sshFormKey.value++
  return true
}
async function openSSHCreate() {
  if (!await newSSHProfile()) return
  createdSSHProfileId.value = ''
  returnToRedis.value = true
  pageMode.value = 'ssh'
}
function onSSHProfileSaved(profile, disconnectedIDs) {
  sshBusy.value = false
  if (disconnectedIDs.length) connectionsStore.showGlobalToast(t('connManager.sshReconnect'), true)
  selectedSSHProfile.value = profile
  if (returnToRedis.value) {
    createdSSHProfileId.value = profile.id
    pageMode.value = 'redis'
    returnToRedis.value = false
  }
}

const selectedConn = ref(null)
const collapsed = ref({})
const dragId = ref(null)
let clickSuppressedUntil = 0
const dragOverGroup = ref(null)
const dragPreview = ref({ group: null, targetId: '', placement: 'before', mode: null })
const suppressHover = ref(false)
const sidebarRef = ref(null)
let dragExpandTimer = null
let suppressHoverTimer = null

const groupedConnections = computed(() => connectionsStore.groupedConnections)
const namedGroups = computed(() => {
  const g = { ...groupedConnections.value }
  delete g['']
  return g
})
const existingGroups = computed(() => Object.keys(namedGroups.value))

function newConnection() {
  selectedConn.value = null
}

function selectConn(conn) {
  if (Date.now() < clickSuppressedUntil) return
  selectedConn.value = {
    ...conn,
    isCluster: conn.is_cluster,
    clusterAddrs: conn.clusterAddrs || conn.cluster_addrs || [],
    proxyEnabled: conn.proxyEnabled ?? conn.proxy_enabled,
    proxyUrl: conn.proxyUrl ?? conn.proxy_url ?? '',
    iconColor: conn.iconColor ?? conn.icon_color ?? '',
    iconText: conn.iconText ?? conn.icon_text ?? '',
    sshEnabled: conn.ssh_enabled,
  }
}

watch(() => props.initialConnection, (conn) => {
  if (conn) {
    selectConn(conn)
  } else {
    selectedConn.value = null
  }
}, { immediate: true })

function toggleGroup(group) {
  collapsed.value[group] = !collapsed.value[group]
}

function onDragStart(connId, event) {
  dragId.value = connId
  dragPreview.value = { group: null, targetId: '', placement: 'before', mode: null }
  if (event && event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    try { event.dataTransfer.setData('text/plain', connId) } catch (e) {}
  }
  document.body.classList.add('is-conn-dragging')
}

function onDragOverItem(group, targetId, event) {
  if (!dragId.value || dragId.value === targetId) return
  const rect = event.currentTarget.getBoundingClientRect()
  const placement = event.clientY - rect.top > rect.height / 2 ? 'after' : 'before'
  dragOverGroup.value = null
  dragPreview.value = { group, targetId, placement, mode: 'item' }
}

function onDragOverGroup(group) {
  if (!dragId.value) return
  if (dragExpandTimer) {
    clearTimeout(dragExpandTimer)
    dragExpandTimer = null
  }
  if (group && collapsed.value[group]) {
    dragExpandTimer = setTimeout(() => {
      collapsed.value[group] = false
      dragExpandTimer = null
    }, 420)
  }
  dragOverGroup.value = group
  dragPreview.value = { group, targetId: '', placement: 'after', mode: 'group' }
}

function onDragLeaveContainer(event) {
  if (event.currentTarget?.contains(event.relatedTarget)) return
  if (dragExpandTimer) {
    clearTimeout(dragExpandTimer)
    dragExpandTimer = null
  }
  dragOverGroup.value = null
  if (dragPreview.value.mode === 'group') {
    dragPreview.value = { group: null, targetId: '', placement: 'before', mode: null }
  }
}

function onDragEnd() {
  if (dragExpandTimer) {
    clearTimeout(dragExpandTimer)
    dragExpandTimer = null
  }
  document.body.classList.remove('is-conn-dragging')
  // 拖拽结束后短暂屏蔽点击，避免松手那一下误选中别的连接
  clickSuppressedUntil = Date.now() + 280
  releaseHoverState()
  dragOverGroup.value = null
  dragId.value = null
  dragPreview.value = { group: null, targetId: '', placement: 'before', mode: null }
}

function isItemDropPreview(targetId, placement) {
  return dragPreview.value.mode === 'item' &&
    dragPreview.value.targetId === targetId &&
    dragPreview.value.placement === placement
}

function isGroupDropPreview(group) {
  return dragPreview.value.mode === 'group' && dragPreview.value.group === group
}
function draggedConnectionGroup() {
  return connectionsStore.connections.find(conn => conn.id === dragId.value)?.group || ''
}
function isCrossGroupDropPreview(group) {
  return isGroupDropPreview(group) && draggedConnectionGroup() !== group
}
function isItemCrossGroupPreview(targetId) {
  if (dragPreview.value.mode !== 'item' || dragPreview.value.targetId !== targetId) return false
  const targetGroup = connectionsStore.connections.find(conn => conn.id === targetId)?.group || ''
  return draggedConnectionGroup() !== targetGroup
}

function groupDropHint(group) {
  return group ? `${t('connManager.moveToGroup')} ${group}` : t('connManager.moveToUngrouped')
}

async function onDropToGroup(targetGroup, targetId = '') {
  const placement = dragPreview.value.targetId === targetId ? dragPreview.value.placement : 'before'
  dragOverGroup.value = null
  if (!dragId.value) return
  if (dragId.value !== targetId) {
    await connectionsStore.moveConnection(dragId.value, targetId, targetGroup, placement)
  }
  onDragEnd()
}

function clearSuppressHover() {
  suppressHover.value = false
  if (suppressHoverTimer) {
    clearTimeout(suppressHoverTimer)
    suppressHoverTimer = null
  }
  window.removeEventListener('mousemove', clearSuppressHover)
}

function releaseHoverState() {
  suppressHover.value = true
  const sidebarEl = sidebarRef.value
  if (sidebarEl) {
    sidebarEl.style.pointerEvents = 'none'
    void sidebarEl.offsetHeight
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (sidebarRef.value) {
          sidebarRef.value.style.pointerEvents = ''
        }
      })
    })
  }
  if (suppressHoverTimer) clearTimeout(suppressHoverTimer)
  window.removeEventListener('mousemove', clearSuppressHover)
  window.addEventListener('mousemove', clearSuppressHover, { once: true })
  suppressHoverTimer = setTimeout(() => {
    clearSuppressHover()
  }, 180)
}

function buildCfg(conn, group) {
  return {
    ...conn,
    group: group !== undefined ? group : (conn.group || ''),
    cluster_addrs: [...(conn.cluster_addrs || [])],
    ssh: conn.ssh ? { ...conn.ssh } : null,
  }
}

// 右键菜单
const ctxMenu = ref({ visible: false, x: 0, y: 0, conn: null })

function showCtxMenu(e, conn) {
  ctxMenu.value = { visible: true, x: e.clientX, y: e.clientY, conn }
}

function closeCtxMenu() {
  ctxMenu.value.visible = false
}

async function moveToGroup(conn, targetGroup) {
  closeCtxMenu()
  if (conn.group !== targetGroup) {
    const result = await connectionsStore.save(buildCfg(conn, targetGroup))
    if (!result.success && !result.cancelled) connectionsStore.showGlobalToast(result.message, false)
  }
}

async function duplicateConn(conn) {
  closeCtxMenu()
  const result = await connectionsStore.duplicate(conn.id)
  if (result.connection) {
    collapsed.value[result.connection.group || ''] = false
    selectConn(result.connection)
  }
}

async function moveToNewGroup(conn) {
  closeCtxMenu()
  // WebView 不支持原生 prompt，直接打开编辑表单，在分组输入框里填新分组
  selectConn(conn)
}

async function deleteConn(conn) {
  closeCtxMenu()
  const result = await connectionsStore.remove(conn)
  if (!result?.success && !result?.cancelled) connectionsStore.showGlobalToast(result?.message, false)
  if (result?.success) {
    if (workspaceStore.activeConnID === conn.id) {
      await workspaceStore.setActiveConn(null, '')
    }
    if (selectedConn.value?.id === conn.id) {
      selectedConn.value = null
    }
  }
}

async function onSaved() {
  const savedId = selectedConn.value?.id
  await connectionsStore.loadConnections()
  // 保持选中同一条
  if (savedId) {
    const updated = connectionsStore.connections.find(c => c.id === savedId)
    if (updated) selectConn(updated)
  } else {
    // 新建后选中最新一条
    const last = connectionsStore.connections[connectionsStore.connections.length - 1]
    if (last) selectConn(last)
  }
}

function onDocClick() {
  closeCtxMenu()
}

onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  if (dragExpandTimer) clearTimeout(dragExpandTimer)
  if (suppressHoverTimer) clearTimeout(suppressHoverTimer)
  window.removeEventListener('mousemove', clearSuppressHover)
  if (sidebarRef.value) {
    sidebarRef.value.style.pointerEvents = ''
  }
})
</script>

<style scoped>
.ssh-account-item { width: 100%; text-align: left; background: transparent; border: none; cursor: pointer; }
.ssh-account-item:disabled { opacity: .6; cursor: not-allowed; }
.cm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background:
    radial-gradient(circle at top, rgba(255,255,255,0.16), transparent 28%),
    rgba(15, 23, 42, 0.42);
  backdrop-filter: blur(10px);
  display: flex;
  align-items: center;
  justify-content: center;
}
.cm-card {
  width: 836px;
  height: 740px;
  max-width: 96vw;
  max-height: 88vh;
  background: rgba(255, 255, 255, 0.86);
  border: 1px solid rgba(226, 232, 240, 0.86);
  border-radius: 24px;
  box-shadow: 0 30px 80px rgba(15, 23, 42, 0.26);
  backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.cm-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 22px 16px;
  border-bottom: 1px solid rgba(226, 232, 240, 0.78);
  background: linear-gradient(180deg, rgba(255,255,255,0.92), rgba(247,250,252,0.82));
  flex-shrink: 0;
}
.cm-title {
  font-size: 15px;
  font-weight: 600;
  color: #111827;
}
.cm-header-actions { display: flex; gap: 8px; align-items: center; }
.btn-new {
  display: inline-flex; align-items: center; justify-content: center;
  padding: 5px 14px;
  background: #3b82f6;
  color: white;
  border: none;
  border-radius: var(--radius-lg);
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  transition: background var(--motion-base);
}
.btn-new:hover { background: #2563eb; }
.btn-mode { gap: 6px; }
.btn-back-redis { background: #047857; box-shadow: 0 2px 8px rgba(4, 120, 87, .2); }
.btn-back-redis:hover { background: #065f46; }
.btn-mode:focus-visible { outline: 2px solid #10b981; outline-offset: 3px; }
.cm-backdrop.theme-dark .btn-back-redis { background: #6ee7b7; color: #064e3b; }
.cm-backdrop.theme-dark .btn-back-redis:hover { background: #a7f3d0; }
.btn-close {
  display: inline-flex; align-items: center; justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  background: rgba(255,255,255,0.74);
  color: #9ca3af;
  border: 1px solid rgba(226,232,240,0.92);
  border-radius: var(--radius-pill);
  cursor: pointer;
  font-size: 14px;
  transition: color var(--motion-fast), border-color var(--motion-fast);
}
.btn-close:hover { color: #dc2626; border-color: #fca5a5; background: #fff1f2; }
.cm-body {
  display: flex;
  flex: 1;
  overflow: hidden;
  background: linear-gradient(180deg, #f8fafc 0%, #f4f7fb 100%);
}
/* 左侧 */
.cm-sidebar {
  width: 260px;
  flex-shrink: 0;
  border-right: 1px solid #e6ebf2;
  overflow-y: auto;
  padding: 10px 0;
  background: linear-gradient(180deg, #f8fafc 0%, #f3f6fa 100%);
  box-shadow: inset -1px 0 0 rgba(255, 255, 255, 0.6);
}
.cm-sidebar.suppress-hover .cm-conn-item:hover {
  background: transparent;
}
.cm-sidebar.suppress-hover .cm-conn-item.selected:hover {
  background: #dbeafe;
}
.cm-group-zone {
  padding: 2px 0;
  border-radius: var(--radius-xs);
  position: relative;
  transition: background var(--motion-base);
}
.cm-group-zone.drag-over { background: #dbeafe; }
.cm-group-zone.cross-group-preview.drag-over { background: rgba(16, 185, 129, 0.12); }
.cm-group-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 10px;
  font-weight: 700;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.72px;
  padding: 5px 14px 3px;
}
.cm-conn-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px;
  cursor: pointer;
  border-radius: var(--radius-md);
  margin: 2px 8px;
  position: relative;
  border: 1px solid transparent;
  transition: background var(--motion-fast), border-color var(--motion-fast), box-shadow var(--motion-fast);
}
.cm-conn-item:hover {
  background: rgba(255, 255, 255, 0.72);
  border-color: rgba(203, 213, 225, 0.7);
}
.cm-conn-item.selected {
  background: linear-gradient(180deg, #eff6ff 0%, #dbeafe 100%);
  border-color: rgba(96, 165, 250, 0.38);
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.08);
}
.cm-conn-item.drop-before,
.cm-conn-item.drop-after {
  background: rgba(59, 130, 246, 0.08);
}
.cm-conn-item.cross-group-preview.drop-before,
.cm-conn-item.cross-group-preview.drop-after {
  background: rgba(16, 185, 129, 0.1);
}
.cm-conn-item.dragging {
  opacity: 0.46;
  transform: scale(0.988);
  background: rgba(59, 130, 246, 0.12);
  box-shadow: inset 0 0 0 1px rgba(59, 130, 246, 0.18);
}
.cm-drop-indicator {
  position: absolute;
  left: 10px;
  right: 10px;
  height: 0;
  pointer-events: none;
  z-index: 2;
}
.cm-drop-indicator::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  background: #3b82f6;
  border-radius: var(--radius-pill);
  box-shadow: 0 0 10px rgba(59, 130, 246, 0.22);
}
.cm-conn-item.cross-group-preview .cm-drop-indicator::before {
  background: #10b981;
  box-shadow: 0 0 10px rgba(16, 185, 129, 0.24);
}
.cm-drop-indicator::after {
  content: '';
  position: absolute;
  left: -1px;
  top: -3px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #3b82f6;
  box-shadow: 0 0 0 2px #f9fafb, 0 0 10px rgba(59, 130, 246, 0.26);
}
.cm-conn-item.cross-group-preview .cm-drop-indicator::after {
  background: #10b981;
  box-shadow: 0 0 0 2px #f9fafb, 0 0 10px rgba(16, 185, 129, 0.3);
}
.cm-drop-indicator.before { top: -1px; }
.cm-drop-indicator.after { bottom: -1px; }
.cm-drop-indicator.after::after { top: -3px; }
.conn-dot {
  width: 7px; height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.conn-dot.connected { background: #22c55e; }
.conn-dot.disconnected { background: #d1d5db; }
.conn-info { min-width: 0; flex: 1; }
.conn-name { display: block; font-size: 13px; color: #1f2937; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cm-conn-item.selected .conn-name { color: #0f172a; }
.conn-host { display: block; font-size: 11px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cm-conn-item.selected .conn-host { color: #64748b; }
.cm-group-block { margin: 4px 0; }
.cm-group-header {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 14px;
  cursor: pointer;
  font-size: 11px;
  font-weight: 600;
  color: #64748b;
  text-transform: uppercase;
  letter-spacing: 0.58px;
  border-radius: var(--radius-md);
  margin: 1px 8px;
  user-select: none;
  border: 1px solid transparent;
  transition: background var(--motion-fast), border-color var(--motion-fast);
}
.cm-group-header:hover {
  background: rgba(255, 255, 255, 0.64);
  border-color: rgba(226, 232, 240, 0.8);
}
.cm-group-header.drag-over { background: #dbeafe; border: 1px dashed #3b82f6; }
.cm-group-header.cross-group-preview.drag-over {
  background: rgba(16, 185, 129, 0.12);
  border-color: #10b981;
}
.cm-drop-group-hint {
  margin-left: auto;
  font-size: 10px;
  color: #2563eb;
  background: rgba(59, 130, 246, 0.1);
  border: 1px solid rgba(59, 130, 246, 0.22);
  border-radius: var(--radius-pill);
  padding: 1px 6px;
  line-height: 1.5;
}
.cm-drop-group-hint.cross-group-preview {
  color: #047857;
  background: rgba(16, 185, 129, 0.12);
  border-color: rgba(16, 185, 129, 0.26);
}
.arrow { font-size: 9px; }
.gname { flex: 1; }
.gcount {
  background: rgba(226, 232, 240, 0.9);
  color: #64748b;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 400;
}
.cm-group-conns { padding-left: 10px; }
.cm-empty {
  text-align: center;
  color: #d1d5db;
  font-size: 13px;
  padding: 30px 16px;
}
/* 右侧表单区 */
.cm-form-area {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  background: linear-gradient(180deg, #fbfcfe 0%, #f7f9fc 100%);
}
/* 右键菜单 */
.ctx-menu {
  position: fixed;
  z-index: 2000;
  background: white;
  border: 1px solid #e5e7eb;
  border-radius: var(--radius-md);
  box-shadow: 0 8px 24px rgba(0,0,0,0.12);
  min-width: 160px;
  padding: 4px 0;
}
.ctx-section-label {
  font-size: 10px;
  color: #9ca3af;
  font-weight: 700;
  text-transform: uppercase;
  padding: 4px 14px 2px;
  letter-spacing: 0.5px;
}
.ctx-item {
  padding: 7px 14px;
  font-size: 13px;
  color: #374151;
  cursor: pointer;
  white-space: nowrap;
}
.ctx-item:hover { background: #f3f4f6; }
.ctx-copy { display: block; width: 100%; text-align: left; border: none; background: transparent; font-family: inherit; }
.ctx-copy:disabled { opacity: .5; cursor: not-allowed; }
.ctx-divider { height: 1px; background: #e5e7eb; margin: 4px 0; }
.ctx-danger { color: #dc2626; }
.ctx-danger:hover { background: #fff1f2; color: #dc2626; }
.cm-backdrop.theme-dark .cm-card {
  background: rgba(15, 23, 42, 0.94);
  border-color: rgba(51, 65, 85, 0.94);
  box-shadow: 0 28px 80px rgba(2, 6, 23, 0.48);
}

.cm-backdrop.theme-dark .cm-header {
  border-bottom-color: rgba(51, 65, 85, 0.88);
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.98), rgba(15, 23, 42, 0.94));
}

.cm-backdrop.theme-dark .cm-title {
  color: #e2e8f0;
}

.cm-backdrop.theme-dark .btn-close {
  background: rgba(15, 23, 42, 0.92);
  color: #94a3b8;
  border-color: rgba(71, 85, 105, 0.96);
}

.cm-backdrop.theme-dark .btn-close:hover {
  color: #fecaca;
  border-color: rgba(248, 113, 113, 0.42);
  background: rgba(127, 29, 29, 0.62);
}

.cm-backdrop.theme-dark .cm-body {
  background: linear-gradient(180deg, #0f172a 0%, #111827 100%);
}

.cm-backdrop.theme-dark .cm-sidebar {
  border-right-color: rgba(51, 65, 85, 0.9);
  background: linear-gradient(180deg, rgba(15, 23, 42, 0.98) 0%, rgba(17, 24, 39, 0.96) 100%);
  box-shadow: inset -1px 0 0 rgba(30, 41, 59, 0.72);
}

.cm-backdrop.theme-dark .cm-sidebar.suppress-hover .cm-conn-item.selected:hover {
  background: rgba(30, 41, 59, 0.96);
}

.cm-backdrop.theme-dark .cm-group-zone.drag-over {
  background: rgba(30, 64, 175, 0.18);
}

.cm-backdrop.theme-dark .cm-group-zone.cross-group-preview.drag-over {
  background: rgba(6, 95, 70, 0.22);
}

.cm-backdrop.theme-dark .cm-conn-item:hover {
  background: rgba(30, 41, 59, 0.88);
  border-color: rgba(71, 85, 105, 0.86);
}

.cm-backdrop.theme-dark .cm-conn-item.selected {
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.98) 0%, rgba(30, 64, 175, 0.18) 100%);
  border-color: rgba(96, 165, 250, 0.34);
  box-shadow: 0 8px 20px rgba(2, 6, 23, 0.28);
}

.cm-backdrop.theme-dark .cm-conn-item.dragging {
  background: rgba(30, 64, 175, 0.22);
  box-shadow: inset 0 0 0 1px rgba(96, 165, 250, 0.22);
}

.cm-backdrop.theme-dark .conn-dot.disconnected {
  background: #475569;
}

.cm-backdrop.theme-dark .conn-name {
  color: #e2e8f0;
}

.cm-backdrop.theme-dark .cm-conn-item.selected .conn-name {
  color: #f8fafc;
}

.cm-backdrop.theme-dark .cm-conn-item.selected .conn-host {
  color: #cbd5e1;
}

.cm-backdrop.theme-dark .cm-group-header {
  color: #94a3b8;
}

.cm-backdrop.theme-dark .cm-group-header:hover {
  background: rgba(30, 41, 59, 0.88);
  border-color: rgba(71, 85, 105, 0.88);
}

.cm-backdrop.theme-dark .cm-group-header.drag-over {
  background: rgba(30, 64, 175, 0.16);
  border-color: #60a5fa;
}

.cm-backdrop.theme-dark .cm-group-header.cross-group-preview.drag-over {
  background: rgba(6, 95, 70, 0.22);
  border-color: #34d399;
}

.cm-backdrop.theme-dark .gcount {
  background: rgba(30, 41, 59, 0.96);
  color: #cbd5e1;
}

.cm-backdrop.theme-dark .cm-empty {
  color: #64748b;
}

.cm-backdrop.theme-dark .cm-form-area {
  background: linear-gradient(180deg, rgba(15, 23, 42, 0.96) 0%, rgba(17, 24, 39, 0.98) 100%);
}

.cm-backdrop.theme-dark .ctx-menu {
  background: rgba(15, 23, 42, 0.98);
  border-color: rgba(71, 85, 105, 0.9);
  box-shadow: 0 18px 40px rgba(2, 6, 23, 0.48);
}

.cm-backdrop.theme-dark .ctx-section-label {
  color: #64748b;
}

.cm-backdrop.theme-dark .ctx-item {
  color: #e2e8f0;
}

.cm-backdrop.theme-dark .ctx-item:hover {
  background: rgba(30, 41, 59, 0.92);
}

.cm-backdrop.theme-dark .ctx-divider {
  background: rgba(51, 65, 85, 0.9);
}

.cm-backdrop.theme-dark .ctx-danger {
  color: #fca5a5;
}

.cm-backdrop.theme-dark .ctx-danger:hover {
  background: rgba(127, 29, 29, 0.56);
  color: #fecaca;
}
</style>
