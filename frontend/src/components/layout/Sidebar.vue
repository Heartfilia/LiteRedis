<template>
  <div
    class="sidebar"
    :class="{
      collapsed: sidebarCollapsed,
      'theme-dark': resolvedThemeMode === 'dark',
      'theme-light': resolvedThemeMode !== 'dark',
    }"
  >
    <div class="sidebar-layers">
      <!-- 图标切换工作区；右侧操作只针对所在行的连接。 -->
      <div class="sidebar-layer sidebar-collapsed-layer" :class="{ visible: sidebarCollapsed }" :inert="!sidebarCollapsed">
        <div class="sidebar-collapsed-bar">
          <div ref="compactList" class="collapsed-icons" @scroll="onCompactScroll">
            <div
              v-for="conn in connectedConnections"
              :key="conn.id"
              class="compact-connection"
              :class="{ active: activeConnID === conn.id }"
              role="group"
              :aria-label="compactName(conn)"
            >
              <button
                type="button" class="compact-switch"
                :title="compactName(conn)" :aria-label="compactName(conn)"
                :aria-current="activeConnID === conn.id ? 'true' : undefined"
                :disabled="connectionsStore.isConnecting(conn.id) || disconnecting.has(conn.id)"
                @click="handleConnect(conn)"
              >
                <span class="collapsed-conn-icon"
                  :class="{ 'collapsed-conn-icon-text': connectionIconCompact(conn) }"
                  :style="{ background: connColor(conn) }">
                  <span class="icon-lines">
                    <span v-for="(line, index) in connectionIconLines(conn)" :key="index">{{ line }}</span>
                  </span>
                </span>
                <span class="compact-status">
                  <span :class="['conn-dot', connectionStateClass(conn.id)]" />
                  <EnvironmentBadge :environment="conn.environment" />
                  <UiIcon v-if="isReadOnlyConn(conn)" name="lock" :size="12" />
                </span>
              </button>
              <div class="compact-actions">
                <button type="button" :title="`${t('sidebar.diagnostics')} · ${compactName(conn)}`"
                  :aria-expanded="diagMenu.visible && diagMenu.conn?.id === conn.id"
                  :disabled="connectionsStore.isConnecting(conn.id) || disconnecting.has(conn.id)"
                  @click.stop="openDiagMenu($event, conn)">
                  <UiIcon name="monitor" :size="15" />
                </button>
                <button type="button" :title="`${t('sidebar.edit')} · ${compactName(conn)}`"
                  :disabled="disconnecting.has(conn.id)" @click="openEdit(conn)">
                  <UiIcon name="edit" :size="14" />
                </button>
                <button type="button" class="compact-disconnect" :title="`${t('sidebar.disconnect')} · ${compactName(conn)}`"
                  :disabled="connectionsStore.isConnecting(conn.id) || disconnecting.has(conn.id)"
                  @click="disconnectConn(conn.id)">
                  <UiIcon name="power" :size="14" />
                </button>
              </div>
            </div>
          </div>
          <button class="btn-expand-bottom" :title="t('sidebar.expand')" @click="sidebarCollapsed = false">
            <span class="btn-expand-glyph" aria-hidden="true">
              <svg viewBox="0 0 16 16" fill="none">
                <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </span>
          </button>
        </div>
      </div>

      <div class="sidebar-layer sidebar-expanded-layer" :class="{ visible: !sidebarCollapsed }" :inert="sidebarCollapsed">
      <div class="connections-heading">
        <UiIcon name="connection" />
        <strong>{{ t('sidebar.connections') }}</strong>
        <span>{{ connectionsStore.connections.length }}</span>
        <button type="button" class="btn-icon" :title="t('sidebar.manageConn')" @click="openConnManager()">
          <UiIcon name="plus" :size="18" />
        </button>
      </div>
      <!-- 连接列表（按分组） -->
      <div class="conn-list" tabindex="0" data-kb-container @keydown="onConnListKeydown">
        <!-- 未分组连接 -->
        <div
          class="ungrouped-zone"
          :class="{
            'drag-over': isGroupDropPreview(''),
            'cross-group-preview': isCrossGroupDropPreview(''),
          }"
          @dragover.prevent="onDragOverGroup('', $event)"
          @dragleave="onDragLeaveContainer"
          @drop.prevent="onDropToGroup('', '')"
        >
        <div
          v-if="isGroupDropPreview('')"
          class="drop-group-hint"
          :class="{ 'cross-group-preview': isCrossGroupDropPreview('') }"
        >{{ groupDropHint('') }}</div>
        <div
          v-for="conn in (groupedConnections[''] || [])"
          :key="conn.id"
          v-kbd-row="{ clickTarget: '.conn-main' }"
          :class="['conn-item', {
            active: activeConnID === conn.id,
            connecting: connectionsStore.isConnecting(conn.id),
            dragging: dragId === conn.id,
            'drop-before': isItemDropPreview(conn.id, 'before'),
            'drop-after': isItemDropPreview(conn.id, 'after'),
            'cross-group-preview': isItemCrossGroupPreview(conn.id),
            'drop-landed': landedId === conn.id,
          }]"
          draggable="true"
          @dragstart="onDragStart(conn.id, $event)"
          @dragend="onDragEnd"
          @dragover.prevent="onDragOverItem('', conn.id, $event)"
          @drop.prevent="onDropToGroup('', conn.id)"
          @contextmenu.prevent="showCtxMenu($event, conn)"
        >
          <div v-if="isItemDropPreview(conn.id, 'before')" class="drop-indicator before" />
          <div v-if="isItemDropPreview(conn.id, 'after')" class="drop-indicator after" />
          <div class="conn-main" :title="conn.name" @click="handleConnect(conn)">
            <span class="conn-avatar" :class="{ 'conn-avatar-text': connectionIconCompact(conn) }" :style="{ background: connColor(conn) }">
              <span class="icon-lines">
                <span v-for="(line, index) in connectionIconLines(conn)" :key="index">{{ line }}</span>
              </span>
            </span>
            <span :class="['conn-dot', connectionStateClass(conn.id)]" />
            <EnvironmentBadge :environment="conn.environment" />
              <span class="conn-name">
                <svg
                  v-if="isReadOnlyConn(conn)"
                  class="conn-lock"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                  :title="t('sidebar.readOnlyBadge')"
                >
                  <rect x="5" y="10.5" width="14" height="9.5" rx="2" stroke="currentColor" stroke-width="1.6"/>
                  <path d="M8.5 10.5V7.8a3.5 3.5 0 017 0v2.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
                </svg>
                {{ conn.name || t('sidebar.unnamed') }}
              <span v-if="connectionsStore.isConnecting(conn.id)" class="connecting-inline">{{ t('sidebar.connecting') }}</span>
            </span>
          </div>
          <div class="conn-actions">
            <button
              v-if="connectionsStore.isConnected(conn.id) && !connectionsStore.isConnecting(conn.id)"
              class="btn-tiny btn-conn-action btn-diagnose"
              :title="t('sidebar.diagnostics')"
              @click.stop="openDiagMenu($event, conn)"
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M3 12h3.4l2.2-5.6 3.7 11.2 2.3-5.6H21" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>
            <span v-if="connectionsStore.isConnecting(conn.id)" class="connecting-spinner" />
            <button class="btn-tiny btn-conn-action" :title="t('sidebar.edit')" @click.stop="openEdit(conn)">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M4 20h4l9.5-9.5-4-4L4 16v4z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
                <path d="M12.8 6.7l4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
              </svg>
            </button>
            <button
              v-if="connectionsStore.isConnected(conn.id) && !connectionsStore.isConnecting(conn.id)"
              class="btn-tiny btn-conn-action btn-disconnect"
              :title="t('sidebar.disconnect')"
              @click.stop="disconnectConn(conn.id)"
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M7 7l10 10M17 7L7 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.5" opacity="0.7"/>
              </svg>
            </button>
            <InlineDeleteConfirm
              v-if="!connectionsStore.isConnected(conn.id) && !connectionsStore.isConnecting(conn.id)"
              class="sidebar-delete-confirm"
              :label="t('sidebar.delete')"
              :confirm-text="t('sidebar.confirmDelete')"
              :reset-token="`${conn.id}:${conn.updated_at}:${activeConnID || ''}`"
              :icon-only="true"
              @confirm="removeConnection(conn)"
            />
          </div>
        </div>
        </div>

        <!-- 命名分组 -->
        <div v-for="(conns, group) in namedGroups" :key="group" class="group-block">
          <div
            v-kbd-row="{ tabindex: 0 }"
            class="group-header"
            @click="toggleGroup(group)"
            :class="{
              'drag-over': isGroupDropPreview(group),
              'cross-group-preview': isCrossGroupDropPreview(group),
            }"
            @dragover.prevent="onDragOverGroup(group, $event)"
            @dragleave="onDragLeaveContainer"
            @drop.prevent="onDropToGroup(group, '')"
          >
            <UiIcon class="group-arrow" :class="{ expanded: !collapsed[group] }" name="chevron" :size="13" />
            <span class="group-name" :title="group">{{ group }}</span>
            <span class="group-count">{{ conns.length }}</span>
            <span
              v-if="isGroupDropPreview(group)"
              class="group-drop-hint"
              :class="{ 'cross-group-preview': isCrossGroupDropPreview(group) }"
            >{{ groupDropHint(group) }}</span>
          </div>
          <div v-if="!collapsed[group]">
            <div
              v-for="conn in conns"
              :key="conn.id"
              v-kbd-row="{ clickTarget: '.conn-main' }"
              :class="['conn-item', 'grouped', {
                active: activeConnID === conn.id,
                connecting: connectionsStore.isConnecting(conn.id),
                dragging: dragId === conn.id,
                'drop-before': isItemDropPreview(conn.id, 'before'),
                'drop-after': isItemDropPreview(conn.id, 'after'),
                'cross-group-preview': isItemCrossGroupPreview(conn.id),
                'drop-landed': landedId === conn.id,
              }]"
              draggable="true"
              @dragstart="onDragStart(conn.id, $event)"
              @dragend="onDragEnd"
              @dragover.prevent="onDragOverItem(group, conn.id, $event)"
              @drop.prevent="onDropToGroup(group, conn.id)"
              @contextmenu.prevent="showCtxMenu($event, conn)"
            >
              <div v-if="isItemDropPreview(conn.id, 'before')" class="drop-indicator before" />
              <div v-if="isItemDropPreview(conn.id, 'after')" class="drop-indicator after" />
              <div class="conn-main" :title="conn.name" @click="handleConnect(conn)">
                <span class="conn-avatar" :class="{ 'conn-avatar-text': connectionIconCompact(conn) }" :style="{ background: connColor(conn) }">
              <span class="icon-lines">
                <span v-for="(line, index) in connectionIconLines(conn)" :key="index">{{ line }}</span>
              </span>
            </span>
                <span :class="['conn-dot', connectionStateClass(conn.id)]" />
            <EnvironmentBadge :environment="conn.environment" />
                <span class="conn-name">
                  <svg
                    v-if="isReadOnlyConn(conn)"
                    class="conn-lock"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                    :title="t('sidebar.readOnlyBadge')"
                  >
                    <rect x="5" y="10.5" width="14" height="9.5" rx="2" stroke="currentColor" stroke-width="1.6"/>
                    <path d="M8.5 10.5V7.8a3.5 3.5 0 017 0v2.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
                  </svg>
                  {{ conn.name || t('sidebar.unnamed') }}
                  <span v-if="connectionsStore.isConnecting(conn.id)" class="connecting-inline">{{ t('sidebar.connecting') }}</span>
                </span>
              </div>
              <div class="conn-actions">
                <button
                  v-if="connectionsStore.isConnected(conn.id) && !connectionsStore.isConnecting(conn.id)"
                  class="btn-tiny btn-conn-action btn-diagnose"
                  :title="t('sidebar.diagnostics')"
                  @click.stop="openDiagMenu($event, conn)"
                >
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M3 12h3.4l2.2-5.6 3.7 11.2 2.3-5.6H21" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </button>
                <span v-if="connectionsStore.isConnecting(conn.id)" class="connecting-spinner" />
                <button class="btn-tiny btn-conn-action" :title="t('sidebar.edit')" @click.stop="openEdit(conn)">
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M4 20h4l9.5-9.5-4-4L4 16v4z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
                    <path d="M12.8 6.7l4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
                  </svg>
                </button>
                <button
                  v-if="connectionsStore.isConnected(conn.id) && !connectionsStore.isConnecting(conn.id)"
                  class="btn-tiny btn-conn-action btn-disconnect"
                  :title="t('sidebar.disconnect')"
                  @click.stop="disconnectConn(conn.id)"
                >
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M7 7l10 10M17 7L7 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.5" opacity="0.7"/>
                  </svg>
                </button>
                <InlineDeleteConfirm
                  v-if="!connectionsStore.isConnected(conn.id) && !connectionsStore.isConnecting(conn.id)"
                  class="sidebar-delete-confirm"
                  :label="t('sidebar.delete')"
                  :confirm-text="t('sidebar.confirmDelete')"
                  :reset-token="`${conn.id}:${conn.updated_at}:${activeConnID || ''}`"
                  :icon-only="true"
                  @confirm="removeConnection(conn)"
                />
              </div>
            </div>
          </div>
        </div>

        <div v-if="!hasConnections" class="empty-hint">
          {{ t('sidebar.noConnections') }}
          <button class="first-connection" type="button" @click="openConnManager()"><UiIcon name="plus" :size="14" />{{ t('connManager.addConn') }}</button>
        </div>
      </div>

      <!-- 底部操作区 -->
      <div class="sidebar-footer">
        <div class="sidebar-links">
          <button type="button" class="sidebar-link-icon sidebar-link-share" :title="t('sidebar.quickShare')" @click="openQuickShare()">
            <span class="sidebar-link-glyph" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" width="12" height="12" aria-hidden="true">
                <path d="M2 2L13 13" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M2 2l7 20 4-9 9-4-20-7z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </span>
          </button>
        </div>
        <div class="footer-actions">
          <button
            class="btn-icon btn-theme"
            :class="{ 'is-open': themeMenu.visible }"
            :title="t('sidebar.themeMenu')"
            :data-theme-pref="settingsStore.themePreference"
            @click.stop="toggleThemeMenu"
          >
            <span class="btn-icon-glyph" aria-hidden="true">
              <ThemeIcon :name="settingsStore.themePreference" />
            </span>
          </button>
          <button class="btn-icon btn-settings" :title="t('sidebar.settings')" @click="openSettings()">
            <span class="btn-icon-glyph" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M12 8.4A3.6 3.6 0 1112 15.6 3.6 3.6 0 0112 8.4z" stroke="currentColor" stroke-width="1.7"/>
                <path d="M4.5 13.5v-3l2.1-.6a5.9 5.9 0 01.7-1.6L6.2 6.3l2.1-2.1 2 1.1c.5-.3 1-.5 1.6-.7l.6-2.1h3l.6 2.1c.6.2 1.1.4 1.6.7l2-1.1 2.1 2.1-1.1 2c.3.5.5 1 .7 1.6l2.1.6v3l-2.1.6a5.9 5.9 0 01-.7 1.6l1.1 2-2.1 2.1-2-1.1c-.5.3-1 .5-1.6.7l-.6 2.1h-3l-.6-2.1a5.9 5.9 0 01-1.6-.7l-2 1.1-2.1-2.1 1.1-2a5.9 5.9 0 01-.7-1.6l-2.1-.6z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
              </svg>
            </span>
          </button>
          <button
            class="btn-icon btn-collapse"
            :class="{ 'is-hidden': !hasConnectedConnections }"
            :title="hasConnectedConnections ? t('sidebar.collapse') : ''"
            :tabindex="hasConnectedConnections ? 0 : -1"
            :aria-hidden="hasConnectedConnections ? null : 'true'"
            @click="hasConnectedConnections && (sidebarCollapsed = true)"
          >
            <span class="btn-icon-glyph" aria-hidden="true">
              <svg viewBox="0 0 16 16" fill="none">
                <path d="M10 3.5L5.5 8l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </span>
          </button>
        </div>
      </div>
      </div>
    </div>

    <!-- 右键菜单：必须 Teleport 到 body，否则会被 .sidebar-layer 的 will-change 层叠上下文困住 -->
    <Teleport to="body">
      <div
        v-if="ctxMenu.visible"
        class="ctx-menu pop-in"
        :class="'theme-' + resolvedThemeMode"
        :style="{ top: ctxMenu.y + 'px', left: ctxMenu.x + 'px' }"
        @click.stop
      >
        <div class="ctx-item" @click="openEdit(ctxMenu.conn); ctxMenu.visible = false">{{ t('sidebar.edit') }}</div>
        <button type="button" class="ctx-item ctx-copy" :disabled="connectionsStore.duplicatingIds.has(ctxMenu.conn.id)" @click="duplicateConnection(ctxMenu.conn)">{{ t('connManager.copyConn') }}</button>
        <div class="ctx-divider" />
        <div class="ctx-item ctx-danger" @click="removeConnection(ctxMenu.conn)">{{ t('sidebar.delete') }}</div>
      </div>
    </Teleport>

    <!-- 诊断菜单：概览 / 内存体检 / 后续监控 -->
    <Teleport to="body">
      <div
        v-if="diagMenu.visible" ref="diagPopup"
        class="ctx-menu diag-menu"
        :class="'theme-' + resolvedThemeMode"
        :style="{ top: diagMenu.y + 'px', left: diagMenu.x + 'px' }"
        @keydown="moveRovingFocus($event, diagPopup, '.diag-item')"
        @click.stop
      >
        <button type="button"
          v-if="diagMenu.conn && !diagMenu.conn.is_cluster"
          class="ctx-item diag-item"
          @click="pickDiag('overview')"
        >
          <svg class="diag-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 6.5h7v5H4zM13 6.5h7v5h-7zM4 12.5h7V18H4zM13 12.5h7V18h-7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
          </svg>
          <span>{{ t('sidebar.connectionOverview') }}</span>
        </button>
        <button type="button" class="ctx-item diag-item" @click="pickDiag('memory')">
          <svg class="diag-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M3 12h3.4l2.2-5.6 3.7 11.2 2.3-5.6H21" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>{{ t('sidebar.memoryDoctor') }}</span>
        </button>
        <button type="button" class="ctx-item diag-item" @click="pickDiag('pubsub')">
          <svg class="diag-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 10.5a11 11 0 0116 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            <path d="M7 13.5a7 7 0 0110 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            <circle cx="12" cy="17.5" r="1.6" fill="currentColor"/>
          </svg>
          <span>{{ t('sidebar.pubsub') }}</span>
        </button>
        <button type="button" class="ctx-item diag-item" @click="pickDiag('monitor')">
          <svg class="diag-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 19V5M4 19h16" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
            <path d="M7 15.5l3.6-4.2 3 2.6L20 7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>{{ t('sidebar.realtimeMonitor') }}</span>
        </button>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="themeMenu.visible"
        class="theme-menu"
        :class="'theme-' + resolvedThemeMode"
        :style="{ left: themeMenu.left + 'px', bottom: themeMenu.bottom + 'px' }"
        @mousedown.stop
        @click.stop
      >
        <div class="theme-menu-title">{{ t('sidebar.themeMenu') }}</div>
        <button
          v-for="option in THEME_OPTIONS"
          :key="option.value"
          type="button"
          class="theme-menu-item"
          :class="{ active: settingsStore.themePreference === option.value }"
          @click="pickTheme(option.value)"
        >
          <span class="theme-menu-icon" aria-hidden="true"><ThemeIcon :name="option.value" /></span>
          <span class="theme-menu-label">
            {{ t(option.labelKey) }}
            <span
              v-if="option.value === 'auto'"
              class="theme-menu-sub"
            >{{ t('sidebar.themeAutoCurrent').replace('{mode}', settingsStore.themeMode === 'dark' ? t('sidebar.themeDark') : t('sidebar.themeLight')) }}</span>
          </span>
          <span v-if="settingsStore.themePreference === option.value" class="theme-menu-check">✓</span>
        </button>
      </div>
    </Teleport>

    <Teleport to="body">
      <Transition name="toast">
        <div v-if="toastMsg" class="sidebar-toast" :class="toastOk ? 'ok' : 'err'">{{ toastMsg }}</div>
      </Transition>
    </Teleport>

    <ConnectionOverviewModal
      v-if="overviewConn"
      :conn-id="overviewConn.id"
      :connection-name="overviewConn.name || t('sidebar.unnamed')"
      :initial-command="overviewCommand"
      @close="closeOverview"
    />

    <MemoryDoctorModal
      v-if="memoryConn"
      :conn-id="memoryConn.id"
      :connection-name="memoryConn.name || t('sidebar.unnamed')"
      @close="memoryConn = null"
    />

    <PubSubModal
      v-if="pubsubConn"
      :conn-id="pubsubConn.id"
      :connection-name="pubsubConn.name || t('sidebar.unnamed')"
      @close="pubsubConn = null"
    />

    <RealtimeMonitorModal
      v-if="monitorConn"
      :conn-id="monitorConn.id"
      :connection-name="monitorConn.name || t('sidebar.unnamed')"
      @close="monitorConn = null"
    />
  </div>
</template>

<script setup>
import EnvironmentBadge from '../common/EnvironmentBadge.vue'
import UiIcon from '../common/UiIcon.vue'
import { computed, ref, inject, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useConnectionsStore } from '../../stores/connections.js'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useSettingsStore } from '../../stores/settings.js'
import { useI18n } from '../../i18n/index.js'
import { BrowserOpenURL } from '../../../wailsjs/runtime/runtime.js'
import { moveRovingFocus } from '../../utils/keyboard.js'
import InlineDeleteConfirm from '../common/InlineDeleteConfirm.vue'
import ConnectionOverviewModal from '../connections/ConnectionOverviewModal.vue'
import MemoryDoctorModal from '../connections/MemoryDoctorModal.vue'
import RealtimeMonitorModal from '../connections/RealtimeMonitorModal.vue'
import PubSubModal from '../connections/PubSubModal.vue'
import { formatDebugMessage } from '../../utils/debug.js'
import { connectionIconCompact, connectionIconLines } from '../../utils/iconText.js'
import { registerEscapeHandler } from '../../utils/shortcuts.js'
import ThemeIcon from '../common/ThemeIcon.vue'

const props = defineProps({
  themeMode: {
    type: String,
    default: 'light',
  },
})

const { t } = useI18n()

const connectionsStore = useConnectionsStore()
const workspaceStore = useWorkspaceStore()
const settingsStore = useSettingsStore()
const resolvedThemeMode = computed(() => props.themeMode || settingsStore.themeMode || 'light')

const openConnManager = inject('openConnManager')
const openSettings = inject('openSettings')

const activeConnID = computed(() => workspaceStore.activeConnID)
const activeConn = computed(() => connectionsStore.connections.find(c => c.id === activeConnID.value))

const groupedConnections = computed(() => connectionsStore.groupedConnections)
const namedGroups = computed(() => {
  const g = { ...groupedConnections.value }
  delete g['']
  return g
})

// 已连接的连接列表（用于折叠栏图标）
const connectedConnections = computed(() =>
  connectionsStore.connections.filter(c => connectionsStore.isConnected(c.id))
)
const hasConnectedConnections = computed(() => connectedConnections.value.length > 0)
const hasConnections = computed(() => connectionsStore.connections.length > 0)
// 是否有「已连接」的 Redis：折叠按钮只在此时出现
// —— 主题切换菜单（浅色 / 暗色 / 跟随系统，后续主题效果继续往这里加）——
const THEME_OPTIONS = [
  { value: 'light', labelKey: 'sidebar.themeLight' },
  { value: 'green', labelKey: 'sidebar.themeGreen' },
  { value: 'dark', labelKey: 'sidebar.themeDark' },
  { value: 'geek', labelKey: 'sidebar.themeGeek' },
  { value: 'auto', labelKey: 'sidebar.themeAuto' },
]
const themeMenu = ref({ visible: false, left: 0, bottom: 0 })
// 按钮上显示当前选择对应的图标（跟随系统用显示器图标）
function toggleThemeMenu(event) {
  if (themeMenu.value.visible) {
    themeMenu.value.visible = false
    return
  }
  const rect = event.currentTarget.getBoundingClientRect()
  themeMenu.value = {
    visible: true,
    left: Math.round(Math.max(8, Math.min(rect.left, window.innerWidth - 190))),
    // 从按钮位置向上弹出
    bottom: Math.round(window.innerHeight - rect.top + 8),
  }
}

function pickTheme(value) {
  settingsStore.setTheme(value)
  themeMenu.value.visible = false
}

function closeThemeMenu(event) {
  if (!themeMenu.value.visible) return
  const target = event && event.target
  if (target && target.closest && target.closest('.theme-menu, .btn-theme')) return
  themeMenu.value.visible = false
}

const overviewConn = ref(null)
// 命令面板点了「最近命令」时，带一条命令进命令台直接执行
const overviewCommand = ref('')
const memoryConn = ref(null)
const diagMenu = ref({ visible: false, x: 0, y: 0, conn: null })
const diagPopup = ref(null)
const monitorConn = ref(null)
const pubsubConn = ref(null)

function connectionStateClass(id) {
  if (connectionsStore.isConnecting(id)) return 'connecting'
  return connectionsStore.isConnected(id) ? 'connected' : 'disconnected'
}

// 连接图标颜色（淡雅色板，按 id 哈希取色）
const AVATAR_COLORS = [
  '#5c7f9e', '#6e8c6a', '#8a6a7a', '#7a6e8a', '#8a7a5a',
  '#5a7a7a', '#7a5a6a', '#6a7a5a', '#7a6a5a', '#5a6a7a',
  '#6a5a8a', '#7a8a6a',
]

function connColor(conn) {
  const customColor = (conn.iconColor || conn.icon_color || '').trim()
  if (/^#[0-9a-fA-F]{6}$/.test(customColor)) return customColor
  let hash = 0
  const s = conn.id || conn.name || conn.host || ''
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]
}

// 图标字符：默认取名称首字，自定义字符由 connectionIconLines 按每行 2 个拆分。

// 折叠状态
const sidebarCollapsed = ref(false)
const compactList = ref(null)
const disconnecting = ref(new Set())
function compactName(conn) {
  const name = conn.name || conn.host || t('sidebar.unnamed')
  return [conn.group, name, isReadOnlyConn(conn) && t('sidebar.readOnlyBadge')].filter(Boolean).join(' / ')
}
watch([sidebarCollapsed, activeConnID], ([collapsed]) => {
  closeDiagMenu()
  if (collapsed) compactList.value?.querySelector('.compact-connection.active')?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })
const toastMsg = ref('')
const toastOk = ref(false)
let toastTimer = null
let dragExpandTimer = null

watch(hasConnections, (value) => {
  if (!value) {
    sidebarCollapsed.value = false
  }
}, { immediate: true })

// 折叠状态下所有 Redis 都断开（断网、服务挂了）时，自动展开回到等待连接的初始状态
watch(hasConnectedConnections, (value) => {
  if (!value && sidebarCollapsed.value) {
    sidebarCollapsed.value = false
  }
})

// 右键菜单
const ctxMenu = ref({ visible: false, x: 0, y: 0, conn: null })
function showCtxMenu(e, conn) {
  ctxMenu.value = { visible: true, x: e.clientX, y: e.clientY, conn }
}
function closeCtxMenu() { ctxMenu.value.visible = false }

// 诊断入口：把概览/体检收进同一个按钮，避免连接行按钮过多挤占名字宽度
async function openDiagMenu(e, conn) {
  ctxMenu.value.visible = false
  if (diagMenu.value.visible && diagMenu.value.conn?.id === conn.id) return closeDiagMenu()
  const trigger = e.currentTarget
  const rect = trigger.getBoundingClientRect()
  const list = sidebarCollapsed.value ? compactList.value : null
  const right = list ? list.getBoundingClientRect().right : rect.right
  diagMenu.value = { visible: true, x: right + 6, y: rect.top - 4, conn, trigger, scrollTop: list?.scrollTop }
  await nextTick()
  const menu = diagPopup.value
  if (!menu || diagMenu.value.conn?.id !== conn.id) return
  diagMenu.value.y = Math.max(8, Math.min(rect.top - 4, window.innerHeight - menu.offsetHeight - 8))
  if (e.detail === 0) menu.querySelector('button')?.focus({ preventScroll: true })
}
function onCompactScroll(event) {
  // 键盘聚焦可能先滚动到按钮，点击后才收到同一位置的 scroll 事件。
  if (diagMenu.value.visible && event.currentTarget.scrollTop !== diagMenu.value.scrollTop) closeDiagMenu()
}
function closeDiagMenu() {
  diagMenu.value.visible = false
  diagMenu.value.trigger = null
}
watch(connectedConnections, list => {
  if (diagMenu.value.visible && !list.some(conn => conn.id === diagMenu.value.conn?.id)) closeDiagMenu()
})
function pickDiag(kind) {
  const conn = connectedConnections.value.find(item => item.id === diagMenu.value.conn?.id)
  closeDiagMenu()
  if (!conn || connectionsStore.isConnecting(conn.id) || disconnecting.value.has(conn.id)) return
  if (kind === 'overview') {
    if (!conn.is_cluster) openOverview(conn)
  } else if (kind === 'monitor') {
    monitorConn.value = conn
  } else if (kind === 'pubsub') {
    pubsubConn.value = conn
  } else {
    openMemory(conn)
  }
}

// 主题菜单打开期间接管 Esc
let disposeThemeEscape = null
watch(() => themeMenu.value.visible, (visible) => {
  if (visible) {
    disposeThemeEscape = registerEscapeHandler(() => { themeMenu.value.visible = false })
    return
  }
  if (disposeThemeEscape) {
    disposeThemeEscape()
    disposeThemeEscape = null
  }
})

// 菜单打开期间接管 Esc
let disposeMenuEscape = null
watch(() => diagMenu.value.visible, (visible) => {
  if (visible) {
    disposeMenuEscape = registerEscapeHandler(() => {
      if (diagPopup.value?.contains(document.activeElement)) diagMenu.value.trigger?.focus({ preventScroll: true })
      closeDiagMenu()
    })
    return
  }
  if (disposeMenuEscape) {
    disposeMenuEscape()
    disposeMenuEscape = null
  }
})

// 命令面板等外部入口通过 window 事件打开连接级面板
const CONN_PANEL_EVENTS = {
  'literedis:open-overview': 'overview',
  'literedis:open-memory': 'memory',
  'literedis:open-pubsub': 'pubsub',
  'literedis:open-monitor': 'monitor',
}

function openPanelForActiveConn(kind) {
  const conn = activeConn.value
  if (!conn || !connectionsStore.isConnected(conn.id)) return
  if (kind === 'overview') {
    // 集群连接没有概览/命令台
    if (conn.is_cluster) return
    overviewConn.value = conn
    return
  }
  if (kind === 'memory') memoryConn.value = conn
  if (kind === 'pubsub') pubsubConn.value = conn
  if (kind === 'monitor') monitorConn.value = conn
}

function handlePanelEvent(event) {
  const kind = CONN_PANEL_EVENTS[event.type]
  if (kind) openPanelForActiveConn(kind)
}

function closeOverview() {
  overviewConn.value = null
  overviewCommand.value = ''
}

function handleRunCommand(event) {
  const conn = activeConn.value
  const command = event && event.detail ? String(event.detail.command || '').trim() : ''
  if (!conn || !command) return
  if (!connectionsStore.isConnected(conn.id) || conn.is_cluster) return
  overviewCommand.value = command
  overviewConn.value = conn
}

onMounted(() => {
  document.addEventListener('click', closeCtxMenu)
  document.addEventListener('click', closeDiagMenu)
  document.addEventListener('click', closeThemeMenu)
  for (const name of Object.keys(CONN_PANEL_EVENTS)) {
    window.addEventListener(name, handlePanelEvent)
  }
  window.addEventListener('literedis:run-command', handleRunCommand)
})
onBeforeUnmount(() => {
  if (disposeMenuEscape) disposeMenuEscape()
  document.removeEventListener('click', closeCtxMenu)
  document.removeEventListener('click', closeDiagMenu)
  document.removeEventListener('click', closeThemeMenu)
  if (disposeThemeEscape) disposeThemeEscape()
  for (const name of Object.keys(CONN_PANEL_EVENTS)) {
    window.removeEventListener(name, handlePanelEvent)
  }
  window.removeEventListener('literedis:run-command', handleRunCommand)
  if (toastTimer) clearTimeout(toastTimer)
  if (dragExpandTimer) clearTimeout(dragExpandTimer)
})

// 编辑连接（打开 ConnectionManager）
function openEdit(conn) {
  openConnManager(conn)
}

async function duplicateConnection(conn) {
  ctxMenu.value.visible = false
  const result = await connectionsStore.duplicate(conn.id)
  if (result.connection) openEdit(result.connection)
}

function openOverview(conn) {
  overviewConn.value = conn
}

function openMemory(conn) {
  memoryConn.value = conn
}

function isReadOnlyConn(conn) {
  return !!(conn?.read_only ?? conn?.readOnly)
}

function openQuickShare() {
  BrowserOpenURL('https://share.litetools.top')
}

function showToast(message, ok = false) {
  toastMsg.value = message
  toastOk.value = ok
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastMsg.value = ''
    toastTimer = null
  }, 3200)
}

function formatError(prefix, message) {
  return `${prefix}: ${formatDebugMessage(message, 'Unknown error')}`
}

// 分组折叠状态
const collapsed = ref({})
function toggleGroup(group) {
  collapsed.value[group] = !collapsed.value[group]
}

// 连接列表：Tab 停在列表上一次，↑/↓ 在连接间移动，Enter 打开
function onConnListKeydown(event) {
  moveRovingFocus(event, event.currentTarget, '.conn-item')
}

// 拖拽
const dragId = ref(null)
const landedId = ref('')
let landedTimer = null
let clickSuppressedUntil = 0
const dragOverGroup = ref(null)
const dragPreview = ref({ group: null, targetId: '', placement: 'before', mode: null })
function onDragStart(connId, event) {
  dragId.value = connId
  dragPreview.value = { group: null, targetId: '', placement: 'before', mode: null }
  // effectAllowed=move 让浏览器显示"移动"光标，拖拽意图更明确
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
  // 拖拽结束后短暂屏蔽点击，避免松手那一下误触「打开连接」
  clickSuppressedUntil = Date.now() + 280
  dragOverGroup.value = null
  dragId.value = null
  dragPreview.value = { group: null, targetId: '', placement: 'before', mode: null }
}

// 落位后给被移动的连接一个短暂的落位高亮
function markLanded(connId) {
  if (!connId) return
  landedId.value = connId
  if (landedTimer) clearTimeout(landedTimer)
  landedTimer = setTimeout(() => {
    landedId.value = ''
    landedTimer = null
  }, 360)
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
  return group ? `${t('connManager.moveToGroup')} ${group}` : t('sidebar.moveToUngrouped')
}
async function onDropToGroup(targetGroup, targetId = '') {
  const placement = dragPreview.value.targetId === targetId ? dragPreview.value.placement : 'before'
  dragOverGroup.value = null
  const movingId = dragId.value
  if (!movingId) return
  if (movingId !== targetId) {
    const result = await connectionsStore.moveConnection(movingId, targetId, targetGroup, placement)
    if (!result || result.success !== false) markLanded(movingId)
  }
  onDragEnd()
}

async function handleConnect(conn) {
  // 刚拖拽完的 280ms 内忽略点击，避免松手误触打开连接
  if (Date.now() < clickSuppressedUntil) return
  if (connectionsStore.isConnecting(conn.id)) return
  if (connectionsStore.isConnected(conn.id)) {
    // 已连接：重新激活，恢复该连接的历史状态（如有）
    const restored = await workspaceStore.setActiveConn(conn.id, conn.name, conn.db || 0)
    if (restored === null) return
    if (restored) {
      // 恢复历史状态时不阻塞界面，总数后台刷新
      workspaceStore.fetchTotalKeys()
    } else {
      // Cluster 模式不默认扫 key，避免模糊查询
      await workspaceStore.switchDB(conn.db || 0)
      if (!conn.is_cluster || conn.allow_cluster_scan) {
        await workspaceStore.search('*')
      }
      workspaceStore.fetchTotalKeys()
    }
    return
  }
  const result = await connectionsStore.connect(conn.id)
  if (result?.cancelled || result?.message === 'connecting') return
  if (result.success) {
    const restored = await workspaceStore.setActiveConn(conn.id, conn.name, result.init_db || 0, { reconnect: true })
    if (restored === null) return
    workspaceStore.keyValueError = null
    workspaceStore.keyValueLoading = false
    if (restored) {
      await workspaceStore.refreshAfterReconnect(conn.id)
    } else {
      if (!conn.is_cluster || conn.allow_cluster_scan) {
        await workspaceStore.search('*')
      }
      workspaceStore.fetchTotalKeys()
    }
  } else {
    showToast(formatError(t('sidebar.connectFailed'), result.message))
  }
}

async function removeConnection(conn) {
  const { id } = conn
  ctxMenu.value.visible = false
  const result = await connectionsStore.remove(conn)
  if (result?.cancelled) return
  if (result?.success) {
    if (activeConnID.value === id) {
      await workspaceStore.setActiveConn(null, '')
    }
    delete workspaceStore.connStates[id]
    workspaceStore.clearSearchHistory(id)
  } else {
    showToast(formatError(t('sidebar.deleteFailed'), result?.message))
  }
}

// 断开连接
async function disconnectConn(id) {
  if (disconnecting.value.has(id) || !connectionsStore.isConnected(id)) return
  disconnecting.value.add(id)
  try {
    if (await connectionsStore.disconnect(id) === false) return
    if (activeConnID.value === id) {
      await workspaceStore.setActiveConn(null, '')
    }
    delete workspaceStore.connStates[id]
  } finally {
    disconnecting.value.delete(id)
  }
}
</script>

<style scoped>
.sidebar {
  width: 200px;
  min-width: 200px;
  margin: var(--app-shell-gap) 0 var(--app-shell-gap) var(--app-shell-gap);
  border-radius: var(--app-panel-radius);
  border: 1px solid var(--app-panel-border);
  background: var(--app-sidebar-bg);
  box-shadow: var(--surface-panel-shadow);
  color: var(--app-muted);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  position: relative;
  transition: width 0.2s ease, min-width 0.2s ease;
}
.sidebar.theme-dark {
  backdrop-filter: none;
  box-shadow: var(--surface-panel-shadow);
}
.sidebar.collapsed {
  width: 44px;
  min-width: 44px;
}
.sidebar-layers {
  position: relative;
  flex: 1;
  min-height: 0;
}
.sidebar-layer {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--motion-slow) ease, transform var(--motion-slow) ease;
  will-change: opacity, transform;
}
.sidebar-collapsed-layer {
  transform: translateX(-10px);
}
.sidebar-expanded-layer {
  transform: translateX(10px);
}
.sidebar-layer.visible {
  opacity: 1;
  transform: translateX(0);
  pointer-events: auto;
}

/* ===== 折叠栏 ===== */
.sidebar-collapsed-bar {
  display: flex;
  flex-direction: column;
  align-items: center;
  height: 100%;
  min-height: 0;
  padding: 5px 0 6px;
}
.collapsed-icons {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 3px 4px;
  width: 100%;
}
.collapsed-icons::-webkit-scrollbar { display: none; }
.compact-connection {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 3px;
  border-radius: 10px;
  padding: 4px 0 4px 3px;
  position: relative;
  transition: background var(--motion-fast);
}
.compact-connection + .compact-connection::before {
  content: '';
  position: absolute;
  inset: -2px 5px auto;
  border-top: 1px solid var(--ui-rule);
  opacity: .65;
}
.compact-connection:hover { background: var(--ui-hover); }
.compact-connection.active { background: var(--ui-selected); box-shadow: inset 3px 0 var(--ui-accent); }
.compact-connection button {
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 6px;
  background: transparent;
  padding: 0;
  cursor: pointer;
  color: var(--ui-secondary);
}
.compact-connection button:disabled { opacity: .48; cursor: default; }
.compact-connection button:focus-visible { outline-offset: -1px; }
.compact-switch { flex-direction: column; width: 40px; gap: 4px; }
.collapsed-conn-icon {
  width: 36px;
  height: 36px;
  border-radius: 9px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  font-size: 17px;
  font-weight: 700;
  flex-shrink: 0;
  transition: box-shadow var(--motion-base);
  box-shadow: inset 0 0 0 1px rgba(0,0,0,.06);
  user-select: none;
}
.compact-switch:enabled:hover .collapsed-conn-icon { box-shadow: 0 0 0 2px var(--ui-accent); }
.collapsed-conn-icon-text { font-size: 13px; letter-spacing: -.2px; }
.compact-status { display: flex; align-items: center; justify-content: center; gap: 3px; height: 15px; }
.compact-actions { display: grid; grid-template-columns: 24px; }
.compact-actions button { height: 22px; transition: background var(--motion-fast), color var(--motion-fast); }
.compact-actions button:is(:enabled:hover, :focus-visible, [aria-expanded="true"]) {
  color: var(--ui-accent);
  background: var(--surface-raised);
}
.compact-actions .compact-disconnect:is(:enabled:hover, :focus-visible) { color: var(--ui-danger); background: var(--ui-danger-bg); }
/* 非 macOS 的折叠栏只有 44px，按钮在图标下方分两行，断开单独一行。 */
html:not(.mac-titlebar) .collapsed-icons { padding-inline: 1px; }
html:not(.mac-titlebar) .compact-connection { flex-direction: column; padding: 5px 0 2px; }
html:not(.mac-titlebar) .collapsed-conn-icon { width: 32px; height: 32px; }
html:not(.mac-titlebar) .compact-status { gap: 1px; }
html:not(.mac-titlebar) .compact-actions { grid-template-columns: 20px 20px; }
html:not(.mac-titlebar) .compact-disconnect { grid-column: 1 / -1; }
.btn-expand-bottom {
  background: transparent;
  color: #64748b;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  width: 28px;
  height: 28px;
  font-size: 11px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin-top: 6px;
  box-shadow: none;
  transition: background var(--motion-base) ease, color var(--motion-base) ease, border-color var(--motion-base) ease;
}
.btn-expand-glyph {
  width: 12px;
  height: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  font-size: 10px;
  transform: translateX(0.5px);
}
.btn-expand-glyph svg {
  width: 12px;
  height: 12px;
  display: block;
}
.btn-expand-bottom:hover {
  background: #eff6ff;
  color: #2563eb;
  border-color: #93c5fd;
}
.sidebar.theme-dark .btn-expand-bottom {
  background: transparent;
  color: #94a3b8;
  border-color: transparent;
  box-shadow: none;
}
.sidebar.theme-dark .btn-expand-bottom:hover {
  background: rgba(30, 41, 59, 0.96);
  color: #e2e8f0;
  border-color: rgba(96, 165, 250, 0.42);
}

/* ===== 展开状态 footer ===== */
.connections-heading {
  height: 46px;
  display: flex;
  flex: none;
  align-items: center;
  gap: 7px;
  padding: 0 12px 0 16px;
  color: var(--ui-secondary);
  font-size: var(--ui-font-caption);
}
.connections-heading strong { font-size: var(--ui-font-title); color: var(--app-text); font-weight: 600; }
.connections-heading .btn-icon { margin-left: auto; color: var(--ui-secondary); }
.sidebar-footer {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-height: var(--ui-bar-height);
  padding: 4px 10px;
  box-sizing: border-box;
  background: var(--app-sidebar-bg);
  position: relative;
}
.sidebar-footer::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 1px;
  background: var(--app-panel-border);
}
.sidebar.theme-dark .sidebar-footer {
  background: var(--app-sidebar-bg);
}
.sidebar.theme-dark .sidebar-footer::before {
  background: rgba(51, 65, 85, 0.92);
}
.sidebar-links {
  display: flex;
  align-items: center;
  gap: 6px;
}
.sidebar-link-icon {
  border: none;
  background: transparent;
  color: #64748b;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  min-width: 22px;
  min-height: 22px;
  border-radius: var(--radius-sm);
  transition: color var(--motion-base), background var(--motion-base);
  text-decoration: none;
  box-sizing: border-box;
  overflow: hidden;
}
.sidebar-link-glyph {
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  flex-shrink: 0;
  transform-origin: center center;
  transition: transform var(--motion-base) ease;
}
.sidebar-link-glyph svg {
  display: block;
  width: 16px;
  height: 16px;
}
.sidebar-link-icon:hover {
  color: #2563eb;
  background: rgba(219, 234, 254, 0.76);
}
.sidebar-link-icon:hover .sidebar-link-glyph {
  transform: scale(1.08);
}
.sidebar.theme-dark .sidebar-link-icon {
  color: #9fb0c7;
  background: transparent;
  border: 1px solid transparent;
}
.sidebar.theme-dark .sidebar-link-icon:hover,
.sidebar.theme-dark .sidebar-link-icon:hover:focus,
.sidebar.theme-dark .sidebar-link-icon:hover:focus-visible,
.sidebar.theme-dark .sidebar-link-icon:hover:active {
  color: #e2e8f0;
  background: rgba(30, 41, 59, 0.98);
  border-color: rgba(51, 65, 85, 0.96);
}
.sidebar-link-icon:focus,
.sidebar-link-icon:focus-visible,
.sidebar-link-icon:active {
  color: #64748b;
  background: transparent;
  outline: none;
  box-shadow: none;
}
.sidebar-link-icon:hover:focus,
.sidebar-link-icon:hover:focus-visible,
.sidebar-link-icon:hover:active {
  color: #2563eb;
  background: rgba(219, 234, 254, 0.76);
}
.sidebar-link-share { color: inherit; }
.footer-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}
.btn-icon {
  background: transparent;
  color: #64748b;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  width: 28px; height: 28px;
  min-width: 28px; min-height: 28px;
  font-size: 14px; line-height: 1;
  cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  box-sizing: border-box;
  overflow: hidden;
  box-shadow: none;
  transition: background var(--motion-base), color var(--motion-base), border-color var(--motion-base), box-shadow var(--motion-base);
}
.btn-icon:hover {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.98), rgba(239, 246, 255, 0.96));
  color: #2563eb;
  border-color: rgba(147, 197, 253, 0.92);
  box-shadow: none;
}
.btn-icon-glyph {
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  transform-origin: center center;
  transition: transform var(--motion-base) ease;
}
.btn-icon-glyph svg {
  width: 16px;
  height: 16px;
  display: block;
  flex-shrink: 0;
}
.btn-icon:hover .btn-icon-glyph {
  transform: scale(1.08);
}
.btn-settings {
  color: #5b6b82;
}
.btn-settings:hover {
  background: linear-gradient(180deg, rgba(255, 255, 255, 1), rgba(238, 246, 255, 0.98));
  color: #2563eb;
}
.btn-theme {
  color: #ca8a04;
  box-shadow: none;
}
.btn-theme:hover {
  background: linear-gradient(180deg, rgba(255, 255, 255, 1), rgba(254, 240, 138, 0.98));
  color: #a16207;
  box-shadow: none;
}
.btn-collapse {
  color: #64748b;
  /* 出现 / 消失都是宽度收放 + 淡入缩放，不再瞬间弹出 */
  transition:
    width var(--motion-base) var(--ease-out),
    min-width var(--motion-base) var(--ease-out),
    padding var(--motion-base) var(--ease-out),
    opacity var(--motion-base) var(--ease-out),
    transform var(--motion-base) var(--ease-out);
}
.btn-collapse.is-hidden {
  width: 0;
  min-width: 0;
  padding: 0;
  border-width: 0;
  /* 抵消相邻的 4px 间距，收起后完全不占位 */
  margin-left: -4px;
  opacity: 0;
  transform: scale(0.5);
  pointer-events: none;
  overflow: hidden;
}
.btn-collapse .btn-icon-glyph { font-size: 10px; }
.btn-collapse:hover {
  background: linear-gradient(180deg, rgba(255, 255, 255, 1), rgba(241, 245, 249, 0.96));
  color: #334155;
}
.btn-icon:disabled {
  cursor: default;
  opacity: 0.46;
  color: #a8b4c5;
  border-color: transparent;
  background: transparent;
  box-shadow: none;
}
.btn-icon:disabled .btn-icon-glyph {
  transform: none !important;
}
.btn-icon:disabled:hover {
  color: #a8b4c5;
  border-color: transparent;
  background: transparent;
  box-shadow: none;
}
.sidebar.theme-dark .btn-icon {
  background: transparent;
  color: #a8b6c9;
  border-color: transparent;
  box-shadow: none;
}
.sidebar.theme-dark .btn-icon:hover {
  background: #1e293b;
  color: #e2e8f0;
  border-color: rgba(96, 165, 250, 0.38);
  box-shadow: none;
}
.sidebar.theme-dark .btn-settings {
  color: #cbd5e1;
}
.sidebar.theme-dark .btn-theme {
  background: transparent;
  color: #fbbf24;
  box-shadow: none;
}
.sidebar.theme-dark .btn-theme:hover {
  background: #243047;
  color: #fde68a;
  box-shadow: none;
}
.sidebar.theme-dark .btn-theme .btn-icon-glyph {
  text-shadow: 0 0 10px rgba(251, 191, 36, 0.22);
}
.sidebar.theme-dark .btn-collapse {
  color: #cbd5e1;
}
.sidebar.theme-dark .btn-icon:disabled,
.sidebar.theme-dark .btn-icon:disabled:hover {
  color: #475569;
  border-color: transparent;
  background: transparent;
}

/* ===== 连接列表 ===== */
.conn-list {
  flex: 1;
  overflow-y: auto;
  padding: 0 0 8px;
  user-select: none;
  -webkit-user-select: none;
}
.conn-item {
  display: flex;
  align-items: center;
  padding: 6px 8px;
  cursor: pointer;
  border-radius: var(--radius-md);
  margin: 2px 8px;
  position: relative;
  overflow: visible;
  border: 1px solid transparent;
  transition: background var(--motion-fast), border-color var(--motion-fast), box-shadow var(--motion-fast);
}
.conn-item.drop-before,
.conn-item.drop-after {
  background: rgba(78, 154, 241, 0.08);
}
.conn-item.cross-group-preview.drop-before,
.conn-item.cross-group-preview.drop-after {
  background: rgba(56, 189, 148, 0.12);
}
.conn-item.dragging {
  opacity: 0.42;
  transform: scale(0.985);
  background: rgba(78, 154, 241, 0.12);
  box-shadow: inset 0 0 0 1px rgba(120, 185, 255, 0.18);
}
/* 落位高亮：松开鼠标后被移动的连接会闪一下，确认"落在这里了" */
.conn-item.drop-landed {
  animation: connLanded 320ms var(--ease-out);
}
@keyframes connLanded {
  0% {
    background: rgba(96, 165, 250, 0.26);
    box-shadow: 0 0 0 1px rgba(96, 165, 250, 0.45);
  }
  100% {
    background: transparent;
    box-shadow: none;
  }
}
.conn-lock {
  width: 11px;
  height: 11px;
  margin-right: 3px;
  vertical-align: -1px;
  color: #f59e0b;
  flex-shrink: 0;
}
.conn-item.dragging .conn-actions {
  display: none;
}
.drop-indicator {
  position: absolute;
  left: 10px;
  right: 10px;
  height: 0;
  pointer-events: none;
  z-index: 3;
}
.drop-indicator::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  transform-origin: left center;
  animation: dropLineIn var(--motion-fast) var(--ease-out);
  background: #69b1ff;
  border-radius: var(--radius-pill);
  box-shadow: 0 0 0 1px rgba(30, 42, 58, 0.45), 0 0 10px rgba(105, 177, 255, 0.35);
}
.conn-item.cross-group-preview .drop-indicator::before {
  background: #34d399;
  box-shadow: 0 0 0 1px rgba(16, 24, 39, 0.38), 0 0 10px rgba(52, 211, 153, 0.35);
}
.drop-indicator::after {
  content: '';
  position: absolute;
  left: -1px;
  top: -3px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #69b1ff;
  box-shadow: 0 0 0 2px #1e2a3a, 0 0 10px rgba(105, 177, 255, 0.45);
}
.conn-item.cross-group-preview .drop-indicator::after {
  background: #34d399;
  box-shadow: 0 0 0 2px #1e2a3a, 0 0 10px rgba(52, 211, 153, 0.45);
}
@keyframes dropLineIn {
  from {
    transform: scaleX(0.2);
    opacity: 0.4;
  }
  to {
    transform: scaleX(1);
    opacity: 1;
  }
}
.drop-indicator.before { top: -1px; }
.drop-indicator.after { bottom: -1px; }
.drop-indicator.after::after { top: -3px; }
.conn-item:hover { background: var(--ui-hover); }
.conn-item.active { background: var(--ui-selected); box-shadow: inset 3px 0 var(--ui-accent); }
.conn-item.active .conn-name { color: var(--ui-accent); font-weight: 600; }
.conn-item.connecting::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(110deg, transparent 0%, rgba(96, 165, 250, 0.08) 35%, rgba(96, 165, 250, 0.18) 50%, rgba(96, 165, 250, 0.08) 65%, transparent 100%);
  transform: translateX(-100%);
  animation: connectingSweep 1.3s linear infinite;
  pointer-events: none;
}
.conn-main { flex: 1; display: flex; align-items: center; gap: 6px; min-width: 0; }

/* 连接图标（方形 avatar） */
.conn-avatar {
  width: 20px;
  height: 20px;
  border-radius: var(--radius-xs);
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
  letter-spacing: 0;
  user-select: none;
}
/* 自定义 2-4 个字符时缩小字号，按每行 2 个排两行；底图尺寸保持不变。 */
.conn-avatar-text {
  font-size: 9px;
  line-height: 0.95;
  letter-spacing: -0.2px;
  overflow: hidden;
}
.icon-lines {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  line-height: 1;
  white-space: nowrap;
}
.conn-avatar-text .icon-lines,
.collapsed-conn-icon-text .icon-lines {
  line-height: 0.95;
}
.conn-item.connecting .conn-avatar {
  animation: avatarFloat 0.9s ease-in-out infinite alternate;
}

.conn-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}
.conn-dot.connected { background: #4CAF50; }
.conn-dot.connecting {
  width: 8px;
  height: 8px;
  background: #60a5fa;
  box-shadow: 0 0 0 0 rgba(96, 165, 250, 0.6);
  animation: dotPulse 1.2s ease-out infinite;
}
.conn-dot.disconnected { background: #9e9e9e; }
.conn-name { font-size: 13px; color: #334155; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; }
.sidebar.theme-dark .conn-dot.disconnected {
  background: #475569;
}
.sidebar.theme-dark .conn-name {
  color: #f1f5f9;
}
.sidebar.theme-dark .conn-item.active .conn-name {
  color: #ffffff;
}
.sidebar.theme-dark .conn-host,
.sidebar.theme-dark .group-header,
.sidebar.theme-dark .group-count,
.sidebar.theme-dark .empty-hint {
  color: #a8b6c9;
}
.connecting-inline {
  margin-left: 6px;
  font-size: 10px;
  color: #3b82f6;
  font-weight: 500;
}
/* 悬浮覆盖：悬停时按钮不再参与布局，避免把连接名挤窄 */
.conn-actions {
  display: none;
  position: absolute;
  right: 5px;
  top: 50%;
  transform: translateY(-50%);
  gap: 2px;
  padding: 2px 3px;
  border-radius: var(--radius-md);
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.14);
  z-index: 2;
}
.sidebar.theme-dark .conn-actions {
  background: rgba(30, 41, 59, 0.96);
  box-shadow: 0 2px 10px rgba(2, 6, 23, 0.5);
}
.conn-item:hover .conn-actions { display: flex; }
.conn-item.connecting .conn-actions { display: flex; }
.btn-conn-action,
:deep(.sidebar-delete-confirm),
:deep(.sidebar-delete-confirm > .btn-tiny) {
  width: 22px;
  min-width: 22px;
  height: 22px;
  min-height: 22px;
  padding: 0;
  border-radius: var(--radius-sm);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 22px;
  line-height: 1;
}
.btn-conn-action {
  font-size: 11px;
}
.btn-conn-action svg {
  width: 12px;
  height: 12px;
  display: block;
  flex-shrink: 0;
}
.connecting-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid rgba(191, 219, 254, 0.35);
  border-top-color: #93c5fd;
  border-radius: 50%;
  animation: spin 0.75s linear infinite;
  flex-shrink: 0;
}
.btn-tiny {
  background: rgba(255, 255, 255, 0.82);
  border: 1px solid rgba(203, 213, 225, 0.96);
  color: #64748b;
  border-radius: var(--radius-sm);
  padding: 1px 5px;
  font-size: 11px;
  cursor: pointer;
  transition: background var(--motion-base) ease, border-color var(--motion-base) ease, color var(--motion-base) ease;
}
.btn-tiny:hover {
  background: #eff6ff;
  border-color: #93c5fd;
  color: #2563eb;
}
.sidebar.theme-dark .btn-tiny {
  background: rgba(30, 41, 59, 0.9);
  border-color: rgba(71, 85, 105, 0.96);
  color: #94a3b8;
}
.sidebar.theme-dark .btn-tiny:hover {
  background: rgba(30, 64, 175, 0.16);
  border-color: rgba(96, 165, 250, 0.38);
  color: #e2e8f0;
}
.btn-tiny.danger:hover { background: #e53e3e; border-color: #e53e3e; color: white; }
:deep(.sidebar-delete-confirm .btn-tiny.danger) {
  border-color: rgba(203, 213, 225, 0.96);
  color: #64748b;
  background: rgba(255, 255, 255, 0.82);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04), inset 0 0 0 1px rgba(255, 255, 255, 0.18);
}
.sidebar.theme-dark :deep(.sidebar-delete-confirm .btn-tiny.danger) {
  background: rgba(30, 41, 59, 0.9);
  border-color: rgba(71, 85, 105, 0.96);
  color: #94a3b8;
  box-shadow: 0 6px 14px rgba(2, 6, 23, 0.24), inset 0 0 0 1px rgba(148, 163, 184, 0.04);
}
:deep(.sidebar-delete-confirm > .btn-tiny.icon-only svg) {
  width: 11px;
  height: 11px;
  display: block;
}
:deep(.sidebar-delete-confirm .btn-tiny.danger:hover) {
  background: rgba(254, 226, 226, 0.86);
  border-color: #f87171;
  color: #dc2626;
}
:deep(.sidebar-delete-confirm .btn-tiny.danger-confirm) {
  background: #b91c1c;
  border-color: #ef4444;
  color: #fff;
}
:deep(.sidebar-delete-confirm .delete-popover) {
  border-color: #334155;
  background: #0f172a;
  box-shadow: 0 12px 28px rgba(2, 6, 23, 0.42);
}
:deep(.sidebar-delete-confirm .delete-popover-arrow) {
  background: #0f172a;
  border-left-color: #334155;
  border-top-color: #334155;
}
:deep(.sidebar-delete-confirm .delete-popover-text) {
  color: #fecaca;
}
:deep(.sidebar-delete-confirm .btn-confirm-yes) {
  color: #86efac;
  border-color: #22c55e;
}
:deep(.sidebar-delete-confirm .btn-confirm-yes:hover) {
  background: #16a34a;
  color: #fff;
}
:deep(.sidebar-delete-confirm .btn-confirm-no) {
  color: #fda4af;
  border-color: #fb7185;
}
:deep(.sidebar-delete-confirm .btn-confirm-no:hover) {
  background: #e11d48;
  color: #fff;
}
.btn-disconnect { color: #f59e0b; border-color: #f59e0b; }
.btn-disconnect:hover { background: rgba(245,158,11,0.2); color: #d97706; }
.btn-overview {
  color: #0f766e;
  border-color: rgba(94, 234, 212, 0.92);
}
.btn-overview:hover {
  background: rgba(204, 251, 241, 0.84);
  color: #0f766e;
  border-color: rgba(45, 212, 191, 0.96);
}
.btn-confirm-yes { color: #16a34a; border-color: #16a34a; }
.btn-confirm-yes:hover { background: #16a34a; color: white; }
.btn-confirm-no { color: #dc2626; border-color: #dc2626; }
.btn-confirm-no:hover { background: #dc2626; color: white; }
.empty-hint { text-align: center; color: var(--ui-secondary); padding: 22px 12px; }
.first-connection {
  display: flex; justify-content: center; gap: 5px; align-items: center;
  margin: 12px auto; padding: 7px 12px; border-radius: 7px;
  border: 1px solid var(--ui-rule); color: var(--ui-accent); background: var(--ui-input); cursor: pointer;
}
.first-connection:hover { background: var(--ui-selected); }
.sidebar.theme-dark .empty-hint {
  color: #64748b;
}

/* 未分组拖拽区域 */
.ungrouped-zone {
  position: relative;
  border-radius: var(--radius-xs);
  transition: background var(--motion-base);
  padding: 1px 0;
}
.ungrouped-zone.drag-over { background: rgba(219, 234, 254, 0.68); }
.ungrouped-zone.cross-group-preview.drag-over { background: rgba(209, 250, 229, 0.74); }
.drop-group-hint,
.group-drop-hint {
  margin-left: auto;
  font-size: 10px;
  color: #8ec5ff;
  background: rgba(78, 154, 241, 0.16);
  border: 1px solid rgba(78, 154, 241, 0.35);
  border-radius: var(--radius-pill);
  padding: 1px 6px;
  line-height: 1.5;
}
.drop-group-hint.cross-group-preview,
.group-drop-hint.cross-group-preview {
  color: #b7f7df;
  background: rgba(52, 211, 153, 0.18);
  border-color: rgba(52, 211, 153, 0.34);
}
.drop-group-hint {
  display: inline-flex;
  align-items: center;
  margin: 2px 6px 4px 14px;
}
.group-block { margin: 12px 0 2px; }
.group-header {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 7px;
  cursor: pointer;
  color: #64748b;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  border-radius: var(--radius-md);
  margin: 1px 8px;
  user-select: none;
  transition: background var(--motion-base), border-color var(--motion-base);
  border: 1px solid transparent;
}
.group-header:hover {
  background: rgba(255, 255, 255, 0.74);
  border-color: rgba(147, 197, 253, 0.24);
}
.sidebar.theme-dark .group-header {
  color: #94a3b8;
}
.sidebar.theme-dark .group-header:hover {
  background: rgba(30, 41, 59, 0.88);
  border-color: rgba(71, 85, 105, 0.82);
}

@keyframes spin {
  to { transform: rotate(360deg); }
}
@keyframes connectingSweep {
  to { transform: translateX(100%); }
}
@keyframes dotPulse {
  0% { box-shadow: 0 0 0 0 rgba(96, 165, 250, 0.6); }
  100% { box-shadow: 0 0 0 8px rgba(96, 165, 250, 0); }
}
@keyframes avatarFloat {
  from { transform: translateY(0); }
  to { transform: translateY(-1px); }
}
.group-header.drag-over { background: rgba(219, 234, 254, 0.72); border: 1px dashed #60a5fa; }
.group-header.cross-group-preview.drag-over {
  background: rgba(209, 250, 229, 0.8);
  border-color: #34d399;
}
.group-arrow { transition: transform var(--motion-fast); }
.group-arrow.expanded { transform: rotate(90deg); }
.group-name { flex: 1; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.group-count { color: inherit; font-variant-numeric: tabular-nums; }

/* ===== 右键菜单 ===== */
.ctx-menu.diag-menu {
  min-width: 168px;
  padding: 5px 0;
}

.diag-item {
  display: flex;
  width: 100%;
  border: 0;
  align-items: center;
  gap: 8px;
}

.diag-icon {
  width: 14px;
  height: 14px;
  flex: 0 0 14px;
  opacity: 0.72;
}

.diag-item:hover .diag-icon {
  opacity: 1;
}

.ctx-menu {
  position: fixed;
  z-index: 2000;
  background: white;
  border: 1px solid #e0e0e0;
  border-radius: var(--radius-sm);
  box-shadow: 0 6px 20px rgba(0,0,0,0.2);
  min-width: 120px;
  padding: 4px 0;
}
.ctx-item {
  padding: 7px 14px;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
  background: transparent;
  color: #333;
}
.ctx-item:hover { background: #f0f0f0; }
.ctx-copy { display: block; width: 100%; text-align: left; border: none; background: transparent; font-family: inherit; }
.ctx-copy:disabled { opacity: .5; cursor: not-allowed; }
.ctx-danger { color: #e53e3e; }
.ctx-danger:hover { background: #fff5f5; color: #e53e3e; }
.ctx-divider { height: 1px; background: #eee; margin: 3px 0; }
.ctx-menu.theme-dark {
  background: rgba(15, 23, 42, 0.98);
  border-color: rgba(71, 85, 105, 0.92);
  box-shadow: 0 18px 40px rgba(2, 6, 23, 0.48);
}
.ctx-menu.theme-dark .ctx-item {
  color: #e2e8f0;
}
.ctx-menu.theme-dark .ctx-item:hover {
  background: rgba(30, 41, 59, 0.92);
}
.ctx-menu.theme-dark .ctx-danger {
  color: #fca5a5;
}
.ctx-menu.theme-dark .ctx-danger:hover {
  background: rgba(127, 29, 29, 0.56);
  color: #fecaca;
}
.ctx-menu.theme-dark .ctx-divider {
  background: rgba(51, 65, 85, 0.88);
}

@keyframes themeMenuIn {
  from { opacity: 0; transform: translateY(6px) scale(0.97); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
.theme-menu {
  position: fixed;
  z-index: 2100;
  /* 位置已经由 left/bottom 定好，动画只做淡入和轻微缩放，不能再位移，否则会先闪到别处 */
  transform-origin: bottom left;
  animation: themeMenuIn var(--motion-fast) var(--ease-out);
  min-width: 168px;
  padding: 5px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  border-radius: var(--radius-md);
  border: 1px solid rgba(203, 213, 225, 0.94);
  background: #fff;
  box-shadow: 0 16px 34px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.05);
}
.theme-menu-title {
  padding: 4px 8px 5px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #94a3b8;
}
.theme-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: #334155;
  font-size: 12px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.theme-menu-item:hover,
.theme-menu-item.active {
  background: rgba(239, 246, 255, 0.96);
  color: #1d4ed8;
}
.theme-menu-icon {
  display: inline-flex;
  color: #64748b;
}
.theme-menu-item.active .theme-menu-icon {
  color: #1d4ed8;
}
.theme-menu-label { flex: 1; }
.theme-menu-sub {
  color: #94a3b8;
  font-weight: 500;
  font-size: 10.5px;
}
.theme-menu.theme-dark .theme-menu-sub {
  color: #7c8aa5;
}
.theme-menu-check { font-size: 11px; color: #1d4ed8; }
.theme-menu.theme-dark {
  background: rgba(15, 23, 42, 0.98);
  border-color: rgba(71, 85, 105, 0.92);
  box-shadow: 0 18px 40px rgba(2, 6, 23, 0.5);
}
.theme-menu.theme-dark .theme-menu-title { color: #64748b; }
.theme-menu.theme-dark .theme-menu-item { color: #cbd5e1; }
.theme-menu.theme-dark .theme-menu-item:hover,
.theme-menu.theme-dark .theme-menu-item.active {
  background: rgba(30, 41, 59, 0.94);
  color: #dbeafe;
}
.theme-menu.theme-dark .theme-menu-icon { color: #94a3b8; }
.theme-menu.theme-dark .theme-menu-item.active .theme-menu-icon { color: #93c5fd; }
.theme-menu.theme-dark .theme-menu-check { color: #93c5fd; }
.btn-icon.btn-theme.is-open {
  background: rgba(239, 246, 255, 0.96);
  color: #1d4ed8;
}

.sidebar-toast {
  position: fixed;
  top: calc(var(--titlebar-height) + 18px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 5000;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 12px;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.18);
  border: 1px solid transparent;
  max-width: min(520px, calc(100vw - 24px));
  word-break: break-word;
}
.sidebar-toast.ok { background: #f0fdf4; color: #166534; border-color: #bbf7d0; }
.sidebar-toast.err { background: #fff1f2; color: #991b1b; border-color: #fecaca; }
.sidebar.theme-dark .sidebar-toast.ok {
  background: rgba(6, 78, 59, 0.96);
  color: #d1fae5;
  border-color: rgba(52, 211, 153, 0.34);
}
.sidebar.theme-dark .sidebar-toast.err {
  background: rgba(127, 29, 29, 0.96);
  color: #fee2e2;
  border-color: rgba(248, 113, 113, 0.34);
}
.sidebar.platform-windows,
:global(.platform-windows) .sidebar {
  -webkit-font-smoothing: auto;
  text-rendering: geometricPrecision;
}

:global(.platform-windows) .sidebar .conn-name {
  font-weight: 500;
  letter-spacing: 0;
}

:global(.platform-windows) .sidebar .btn-icon-glyph,
:global(.platform-windows) .sidebar .btn-expand-glyph,
:global(.platform-windows) .sidebar .btn-conn-action svg,
:global(.platform-windows) .sidebar .sidebar-link-glyph svg {
  transform: translateZ(0);
}
.toast-enter-active, .toast-leave-active { transition: opacity 0.25s, transform 0.25s; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateX(-50%) translateY(-12px); }

</style>
