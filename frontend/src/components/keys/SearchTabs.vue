<template>
  <div class="search-tabs" :class="`theme-${settingsStore.themeMode || 'light'}`" v-if="sessions.length > 0">
    <div class="tabs-bar">
      <div
        v-for="s in sessions"
        :key="s.id"
        :class="['tab', { active: activeSessionId === s.id }]"
        @click="workspaceStore.activeSessionId = s.id"
      >
          <span class="tab-label" :title="s.pattern">{{ s.pattern === '*' ? t('keyTree.all') : s.pattern }}</span>
          <button class="tab-close" :aria-label="t('keyEditor.close')" @click.stop="workspaceStore.closeSession(s.id)">×</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useSettingsStore } from '../../stores/settings.js'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useI18n } from '../../i18n/index.js'

const workspaceStore = useWorkspaceStore()
const { t } = useI18n()
const settingsStore = useSettingsStore()
const sessions = computed(() => workspaceStore.searchSessions)
const activeSessionId = computed(() => workspaceStore.activeSessionId)
</script>

<style scoped>
.search-tabs {
  border-bottom: 1px solid var(--app-panel-border);
  flex-shrink: 0;
}
.tabs-bar {
  display: flex;
  overflow-x: auto;
  gap: 4px;
  padding: 0 9px;
}
.tab {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 5px;
  font-size: 12px;
  color: var(--ui-secondary);
  cursor: pointer;
  white-space: nowrap;
  border-bottom: 2px solid transparent;
}
.tab:hover { background: var(--ui-hover); }
.tab.active {
  color: var(--ui-accent);
  border-bottom-color: currentColor;
  font-weight: 500;
}
.tab-label { max-width: 120px; overflow: hidden; text-overflow: ellipsis; }
.tab-close {
  background: transparent;
  border: none;
  color: var(--surface-muted);
  font-size: 14px;
  cursor: pointer;
  padding: 0 2px;
  line-height: 1;
}
.tab-close:hover { color: var(--ui-danger); background: var(--ui-danger-bg); border-radius: 4px; }
</style>
