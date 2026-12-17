<template>
  <Teleport to="body">
    <div class="settings-backdrop backdrop-in" :class="`theme-${settingsStore.themeMode || 'light'}`">
      <div class="settings-card dialog-in">
        <SettingsPanel @close="$emit('close')" />
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { onBeforeUnmount, onMounted } from 'vue'
import { useSettingsStore } from '../../stores/settings.js'
import SettingsPanel from './SettingsPanel.vue'
import { registerEscapeHandler } from '../../utils/shortcuts.js'
const emit = defineEmits(['close'])
const settingsStore = useSettingsStore()

let disposeEscape = null
onMounted(() => { disposeEscape = registerEscapeHandler(() => emit('close')) })
onBeforeUnmount(() => { if (disposeEscape) disposeEscape() })
</script>

<style scoped>
.settings-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(15, 23, 42, 0.32);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
}
.settings-card {
  width: 580px;
  max-width: 95vw;
  max-height: 86vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  border-radius: 18px;
  background: var(--surface-base);
  border: 1px solid var(--surface-border);
  box-shadow: var(--surface-dialog-shadow);
}
</style>
