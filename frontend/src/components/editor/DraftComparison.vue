<template>
  <button ref="trigger" type="button" @click="open = true">
    {{ t('keyEditor.draftDiff') }}
    <Teleport to="body">
      <div v-if="open" class="draft-mask" :class="{ dark: ['dark', 'geek'].includes(settings.themeMode) }" @click.self="close">
        <section ref="dialog" role="dialog" aria-modal="true" :aria-label="t('keyEditor.draftDiff')" @keydown.tab="trapFocus">
          <header>
            <h3>{{ t('keyEditor.draftDiff') }} · <code>{{ title }}</code></h3>
            <button type="button" @click="close">{{ t('keyEditor.close') }}</button>
          </header>
          <p>{{ t('keyEditor.draftHint') }}</p>
          <ComparisonResults :pair="pair" :left-label="t('keyEditor.draftBase')" :right-label="t('conflict.draft')" />
        </section>
      </div>
    </Teleport>
  </button>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from '../../i18n/index.js'
import { useSettingsStore } from '../../stores/settings.js'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { registerEscapeHandler } from '../../utils/shortcuts.js'
import ComparisonResults from './ComparisonResults.vue'

const props = defineProps({ original: String, draft: String, title: String })
const { t } = useI18n()
const settings = useSettingsStore()
const open = ref(false)
const workspace = useWorkspaceStore()
watch(() => workspace.activeKeyTab?.id, () => { open.value = false })
const dialog = ref(null)
const trigger = ref(null)
const pair = computed(() => [props.original, props.draft].map(value => ({ state: 'ok', type: 'string', rows: [['$', value]] })))

function close() {
  open.value = false
  trigger.value?.focus()
}
function trapFocus(event) {
  const controls = dialog.value.querySelectorAll('button:enabled, input:enabled')
  const first = controls[0], last = controls[controls.length - 1]
  if (document.activeElement === (event.shiftKey ? first : last)) {
    event.preventDefault()
    const next = event.shiftKey ? last : first
    next?.focus()
  }
}
watch(() => [props.original, props.draft, props.title], () => { open.value = false })
watch(open, (visible, _, onCleanup) => {
  if (!visible) return
  onCleanup(registerEscapeHandler(close))
  nextTick(() => dialog.value?.querySelector('button')?.focus())
})
</script>

<style scoped>
.draft-mask { --bg: #fff; --fg: #1e293b; --sub: #53647b; --edge: #cbd5e1; --soft: #f1f5f9; position: fixed; inset: 0; z-index: 10070; display: grid; place-items: center; background: #0008; }
.dark { --bg: #17202e; --fg: #e2e8f0; --sub: #b4c2d6; --edge: #465469; --soft: #222f42; color-scheme: dark; }
section { width: min(1000px, 94vw); max-height: 90vh; padding: 20px; overflow: auto; background: var(--bg); color: var(--fg); font-size: 13px; border-radius: var(--radius-lg); box-shadow: 0 20px 60px #0005; }
header { display: flex; gap: 12px; align-items: center; justify-content: space-between; }
h3 { margin: 0; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
p { color: var(--sub); font-size: 12px; }
header button { flex: none; font: inherit; color: inherit; background: var(--bg); padding: 6px 9px; border: 1px solid var(--edge); border-radius: 7px; cursor: pointer; }
</style>
