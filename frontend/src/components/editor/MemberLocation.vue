<template>
  <ValueLocation :location="location" :inert="open">
    <button v-if="doc" ref="trigger" class="view-member-json" type="button" aria-haspopup="dialog"
      @click="preview">{{ labels.viewJson }}</button>
  </ValueLocation>
  <ExpandModal v-if="doc" :show="open" :content="source" :title="title" @close="close">
    <template #preview>
      <ValueLocation :location="inside" :member-indices="doc.indices">
        <button type="button" class="toggle-member-view" @click="toggleView">
          {{ t(tree ? 'keyEditor.jsonTextView' : 'keyEditor.jsonTreeView') }}
        </button>
      </ValueLocation>
      <JsonViewer v-if="tree" :data="doc.data" :target="inside.target" @filtering="filtering = $event" />
      <pre v-else ref="raw" class="member-raw"><ValueMark :parts="location.mark" /></pre>
    </template>
  </ExpandModal>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from '../../i18n/index.js'
import { valueLocationLabel, valueSearchLabels } from '../../i18n/valueSearch.js'
import { memberJsonDocument, memberJsonText } from '../../utils/memberJson.js'
import { jsonTargetFor } from '../../utils/jsonTree.js'
import JsonViewer from '../common/JsonViewer.vue'
import ExpandModal from './ExpandModal.vue'
import ValueLocation from './ValueLocation.vue'
import ValueMark from './ValueMark.vue'

const props = defineProps({ location: Object, editing: Boolean })
const { t, lang } = useI18n()
const labels = computed(() => valueSearchLabels[lang.value])
const open = ref(false)
const tree = ref(false)
const filtering = ref(false)
const raw = ref(null)
const trigger = ref(null)
const hit = computed(() => props.location?.hit)
const source = computed(() => props.editing ? null : memberJsonText(props.location))
// Only reparse when the verified member or search changes, not on each step.
const matches = computed(() => hit.value?.group?.matches)
const anchor = computed(() => hit.value?.anchor)
const kind = computed(() => hit.value?.kind)
const position = computed(() => hit.value?.location)
const doc = computed(() => source.value && memberJsonDocument(source.value, matches.value, anchor.value, kind.value, position.value))
const title = computed(() => {
  if (!doc.value) return ''
  const label = valueLocationLabel(labels.value, hit.value, props.location.mark)
  const row = kind.value === 'member' ? ` #${props.location.mark.index + 1}` : ''
  return `${hit.value.key} · ${label}${row} · ${labels.value.jsonPreview}`
})
// A repeat reveal creates a fresh location even when the hit itself is unchanged.
const target = computed(() => jsonTargetFor(doc.value, props.location?.hit.offset))
const inside = computed(() => {
  if (!tree.value) return props.location
  if (filtering.value) return { hit: hit.value, status: 'treeFilter' }
  if (!target.value) return { hit: hit.value, status: 'tree' }
  return { hit: hit.value, target: target.value, mark: target.value.parts, status: 'located' }
})

function preview() {
  if (!doc.value) return
  filtering.value = false
  tree.value = !!target.value
  open.value = true
}
function toggleView() {
  filtering.value = false
  tree.value = !tree.value
}
function close() {
  open.value = false
  nextTick(() => trigger.value?.focus({ preventScroll: true }))
}
// Drop the preview if the tab, row, page, or search is replaced. The next
// member must be explicitly opened and can never inherit a previous draft.
watch(doc, () => { open.value = false })
watch([raw, () => props.location], () => {
  if (!open.value || tree.value || !raw.value) return
  const mark = raw.value.querySelector('mark')
  if (mark) raw.value.scrollTop = mark.offsetTop - raw.value.clientHeight / 2
}, { flush: 'post' })
</script>

<style scoped>
.view-member-json, .toggle-member-view { flex: none; border: 0; padding: 3px 6px; border-radius: 5px; background: var(--ui-selected); color: var(--ui-accent); cursor: pointer; font: inherit; }
.view-member-json:hover, .toggle-member-view:hover { background: var(--ui-hover); }
.member-raw { position: relative; flex: 1; min-height: 0; margin: 0; overflow: auto; padding: 12px; background: var(--surface-inset); color: var(--surface-text); white-space: pre-wrap; overflow-wrap: anywhere; font: var(--ui-font-body)/1.6 var(--ui-code); }
.member-raw :deep(mark) { background: #ffe490; color: #412800; }
</style>
