<template>
  <div ref="strip" class="key-tabs" role="tablist" :aria-label="t('keyTabs.label')" @wheel="scrollTabs">
    <div v-for="(tab, index) in store.keyTabs" :key="tab.id" :id="`key-tab-${tab.id}`"
      role="tab" :aria-selected="tab === store.activeKeyTab" :aria-controls="`key-panel-${tab.id}`"
      :tabindex="tab === store.activeKeyTab ? 0 : -1" :data-tab="tab.id"
      class="key-tab" :class="{ active: tab === store.activeKeyTab, preview: !tab.pinned, dirty: tabHasDraft(tab.id),
        'drop-before': drop?.id === tab.id && !drop.after, 'drop-after': drop?.id === tab.id && drop.after }"
      :title="[tab.key, !tab.pinned && t('keyTabs.preview'), tabHasDraft(tab.id) && t('keyTabs.dirty')].filter(Boolean).join(' · ')"
      @click="activate(tab)" @dblclick="store.pinKeyTab(tab.id)" @keydown="onKey($event, index)"
      @pointerdown="startDrag($event, tab.id)" @mousedown.middle.prevent @auxclick.middle.prevent="store.closeKeyTabs(tab.id)"
      @contextmenu.prevent="showMenu($event, tab)">
      <span class="tab-type" :style="{ backgroundColor: getTypeColor(tab.value?.type).dot }" />
      <span class="key-tab-name">{{ tab.key }}</span>
      <button class="key-tab-close" tabindex="-1" :aria-label="t('keyTabs.close')" :title="t('keyTabs.close')"
        @pointerdown.stop @click.stop="store.closeKeyTabs(tab.id)" @dblclick.stop>×</button>
    </div>
  </div>
  <Teleport to=".app-layout">
    <div v-if="menu" class="key-tab-backdrop" @pointerdown.self="menu = null" @contextmenu.prevent="menu = null">
      <div ref="popup" class="key-tab-menu" role="menu" :style="{ left: `${menu.x}px`, top: `${menu.y}px` }">
        <button v-if="!menu.tab.pinned" role="menuitem" @click="action('pin')">{{ t('keyTabs.pin') }}</button>
        <button role="menuitem" @click="action('one')">{{ t('keyTabs.close') }}</button>
        <button role="menuitem" :disabled="store.keyTabs.length < 2" @click="action('others')">{{ t('keyTabs.others') }}</button>
        <button role="menuitem" :disabled="store.keyTabs.at(-1) === menu.tab" @click="action('right')">{{ t('keyTabs.right') }}</button>
        <button role="menuitem" @click="action('all')">{{ t('keyTabs.all') }}</button>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useI18n } from '../../i18n/index.js'
import { getTypeColor } from '../../utils/typeColors.js'
import { tabHasDraft } from '../../utils/editSafety.js'
import { registerEscapeHandler } from '../../utils/shortcuts.js'

const store = useWorkspaceStore()
const { t } = useI18n()
const strip = ref(null)
const popup = ref(null)
const menu = ref(null)
const drop = ref(null)
let drag = null
let dragged = false

watch(() => store.keyTabs.map(tab => tab.id), () => { menu.value = null })
watch(() => store.activeKeyTab?.id, () => {
  menu.value = null
  strip.value?.querySelector('.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
}, { flush: 'post', immediate: true })
watch(menu, (value, _, clean) => {
  if (value) clean(registerEscapeHandler(() => { menu.value = null }))
})

function scrollTabs(event) {
  if (strip.value.scrollWidth <= strip.value.clientWidth || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
  event.preventDefault()
  strip.value.scrollLeft += event.deltaY
}
function activate(tab) {
  if (!dragged) store.selectKey(tab.key)
}
async function onKey(event, index) {
  const tabs = store.keyTabs
  const targets = { Home: 0, End: tabs.length - 1, ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    store.selectKey(tabs[index].key, { pin: true })
  } else if (Object.hasOwn(targets, event.key)) {
    event.preventDefault()
    const target = tabs[targets[event.key]]
    await store.selectKey(target.key)
    document.getElementById(`key-tab-${store.activeKeyTab?.id}`)?.focus()
  }
}
async function showMenu(event, tab) {
  menu.value = { tab, x: event.clientX, y: event.clientY }
  await nextTick()
  if (!popup.value) return
  menu.value.x = Math.max(4, Math.min(event.clientX, window.innerWidth - popup.value.offsetWidth - 4))
  menu.value.y = Math.max(4, Math.min(event.clientY, window.innerHeight - popup.value.offsetHeight - 4))
}
function action(mode) {
  const { id } = menu.value.tab
  menu.value = null
  if (mode === 'pin') store.pinKeyTab(id)
  else store.closeKeyTabs(id, mode)
}
function startDrag(event, id) {
  if (event.button !== 0) return
  dragged = false
  drag = { id, x: event.clientX }
  window.addEventListener('pointermove', moveDrag)
  window.addEventListener('pointerup', finishDrag)
  window.addEventListener('pointercancel', resetDrag)
  window.addEventListener('blur', resetDrag)
}
function moveDrag(event) {
  if (!dragged && Math.abs(event.clientX - drag.x) < 5) return
  dragged = true
  const rect = strip.value.getBoundingClientRect()
  if (event.clientX < rect.left + 24) strip.value.scrollLeft -= 18
  if (event.clientX > rect.right - 24) strip.value.scrollLeft += 18
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.key-tab')
  if (!target) { drop.value = null; return }
  const { left, width } = target.getBoundingClientRect()
  drop.value = { id: Number(target.dataset.tab), after: event.clientX >= left + width / 2 }
}
function finishDrag() {
  if (drop.value) store.moveKeyTab(drag.id, drop.value.id, drop.value.after)
  resetDrag()
}
function resetDrag() {
  drag = null
  drop.value = null
  window.removeEventListener('pointermove', moveDrag)
  window.removeEventListener('pointerup', finishDrag)
  window.removeEventListener('pointercancel', resetDrag)
  window.removeEventListener('blur', resetDrag)
}
onBeforeUnmount(resetDrag)
</script>

<style scoped>
.key-tabs {
  display: flex; flex: 0 0 auto; overflow-x: auto; scrollbar-width: thin; user-select: none;
  background: var(--surface-chrome); border-bottom: 1px solid var(--surface-border);
}
.key-tab {
  position: relative; display: flex; align-items: center; gap: 7px; height: 33px; flex: none;
  padding: 0 6px 0 11px; max-width: min(220px, 70%); cursor: pointer; color: var(--ui-secondary);
  border-right: 1px solid var(--surface-border); font-size: var(--ui-font-body);
}
.key-tab-name { text-overflow: ellipsis; overflow: hidden; white-space: pre; }
.key-tab.preview .key-tab-name { font-style: italic; }
.tab-type { height: 6px; width: 6px; flex: none; border-radius: 50%; }
.key-tab:hover, .key-tab-close:hover, .key-tab-menu button:enabled:hover { background: var(--ui-hover); }
.key-tab.active { color: var(--surface-text); background: var(--app-panel-bg); box-shadow: inset 0 2px var(--ui-accent); }
.key-tab-close { display: grid; place-items: center; width: 18px; height: 18px; padding: 0; font-size: 15px; flex: none; }
.key-tab-close, .key-tab-menu button { background: none; color: inherit; border: none; cursor: pointer; border-radius: 4px; }
.dirty .key-tab-close:not(:hover) { font-size: 0; }
.dirty .key-tab-close:not(:hover)::before { content: ''; width: 7px; height: 7px; background: var(--ui-accent); border-radius: 50%; }
.drop-before::after, .drop-after::after { content: ''; position: absolute; inset: 0 auto 0 0; width: 2px; background: var(--ui-accent); }
.drop-after::after { right: 0; left: auto; }
.key-tab-backdrop { position: fixed; inset: 0; z-index: 1500; }
.key-tab-menu {
  position: absolute; display: grid; padding: 4px; background: var(--surface-raised); color: var(--surface-text);
  border: 1px solid var(--surface-border); border-radius: 8px; box-shadow: 0 6px 24px #0002;
}
.key-tab-menu button { font-size: var(--ui-font-body); text-align: left; padding: 7px 14px; }
.key-tab-menu button:disabled { opacity: .45; cursor: default; }
</style>
