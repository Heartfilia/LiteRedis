<template>
  <component v-if="editor" :is="editor" :key-value="tab.value" />
  <div v-else class="empty-state">{{ t('keyEditor.unsupportedType', { type: tab.value.type }) }}</div>
</template>

<script setup>
import { computed, provide, watch } from 'vue'
import { keyTabScope, tabHasDraft } from '../../utils/editSafety.js'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useI18n } from '../../i18n/index.js'
import StringEditor from './StringEditor.vue'
import HashEditor from './HashEditor.vue'
import ListEditor from './ListEditor.vue'
import SetEditor from './SetEditor.vue'
import ZSetEditor from './ZSetEditor.vue'
import StreamEditor from './StreamEditor.vue'

const props = defineProps({ tab: { type: Object, required: true } })
const workspace = useWorkspaceStore()
const { t } = useI18n()
const editors = { string: StringEditor, hash: HashEditor, list: ListEditor, set: SetEditor, zset: ZSetEditor, stream: StreamEditor }
const editor = computed(() => Object.hasOwn(editors, props.tab.value.type) && editors[props.tab.value.type])
provide(keyTabScope, props.tab.id)
watch(() => tabHasDraft(props.tab.id), dirty => {
  if (dirty) workspace.pinKeyTab(props.tab.id)
})
</script>
