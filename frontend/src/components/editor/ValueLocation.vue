<template>
  <div v-if="location" class="value-location" :class="location.status" role="status">
    <div class="position">
      <strong>{{ text[location.status] }}</strong>
      <button v-if="location.target" type="button" class="copy-path" :title="location.target.jsonPath"
        :aria-label="t('keyEditor.jsonCopyPath')" @click="copyPath">
        <code>{{ location.target.jsonPath }}</code>
        <span>{{ copyStatus ? t(copyStatus) : t('keyEditor.jsonCopyPath') }}</span>
      </button>
      <span v-else :title="label">{{ label }}</span>
      <slot />
      <ValueMatchNav :group="hit.group" :indices="memberIndices" compact />
      <button v-if="location.mark" type="button" @click="reveal">{{ text.reveal }}</button>
      <button v-else-if="location.jump" type="button" @click="openPage">{{ text.jump }}</button>
      <button v-if="!memberIndices" type="button" class="dismiss" :aria-label="text.dismiss" :title="text.dismiss" @click="store.valueHit = null">×</button>
    </div>
    <code v-if="!location.mark">{{ hit.before }}<mark>{{ hit.match }}</mark>{{ hit.after }}</code>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { copyToClipboard } from '../../utils/clipboard.js'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useI18n } from '../../i18n/index.js'
import { valueSearchLabels, valueLocationLabel } from '../../i18n/valueSearch.js'
import ValueMatchNav from '../common/ValueMatchNav.vue'

const props = defineProps({ location: Object, memberIndices: Array })
const store = useWorkspaceStore()
const { lang, t } = useI18n()
const text = computed(() => valueSearchLabels[lang.value])
const hit = computed(() => props.location.hit)
const label = computed(() => valueLocationLabel(text.value, hit.value, props.location.mark))
const copyStatus = ref('')
let copyTimer, copySequence = 0
function resetCopy() {
  copySequence++
  clearTimeout(copyTimer)
  copyStatus.value = ''
}
watch(() => props.location?.target, resetCopy)
onBeforeUnmount(resetCopy)
async function copyPath() {
  resetCopy()
  const sequence = copySequence
  const ok = await copyToClipboard(props.location.target.jsonPath)
  if (copySequence !== sequence) return
  copyStatus.value = ok ? 'keyEditor.jsonCopied' : 'keyTree.copyFailed'
  copyTimer = setTimeout(resetCopy, 1500)
}
function reveal() {
  if (store.valueHit) store.valueHit = { ...store.valueHit }
}
function openPage() {
  const selected = store.valueHit
  if (!selected || selected.tabID !== store.activeKeyTab?.id || !props.location.jump) return
  void store.selectKey(selected.row.key, {
    refresh: true, preserveCurrentValue: true, valueHit: selected.row,
    isCurrentHit: () => store.valueHit === selected && props.location?.jump,
  })
}
</script>

<style scoped>
.value-location { flex: none; padding: 5px 9px; border-radius: 6px; background: var(--surface-inset); font-size: var(--ui-font-caption); color: var(--ui-secondary); }
.position { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; }
.position strong { font-weight: 500; color: var(--surface-text); }
.located strong { color: var(--ui-accent); }
.position > span { flex: 1 1 75px; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
button { flex: none; padding: 2px 4px; font: inherit; border: none; color: var(--ui-accent); background: transparent; cursor: pointer; }
.dismiss { font-size: 16px; line-height: 1; color: var(--ui-secondary); }
button:hover { background: var(--ui-hover); border-radius: 4px; }
.copy-path { display: flex; align-items: center; gap: 6px; flex: 1 1 180px; min-width: 0; text-align: left; }
.copy-path code { font-family: var(--ui-code); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--surface-text); }
.copy-path span { flex: none; }
.value-location > code { display: block; max-height: 4.5em; overflow: auto; color: var(--surface-text); white-space: pre-wrap; overflow-wrap: anywhere; }
mark { color: #412800; background: #ffe490; }
</style>
