<template>
  <p v-if="!result" role="status">{{ text('类型不一致或未取得完整数据，未比较内容。', 'Content not compared: different types or incomplete data.') }}</p>
  <template v-else>
    <div class="summary" role="status">
      <span v-for="(count, status) in result.counts" :key="status">{{ labels[status] }} {{ count }}</span>
      <label v-if="pair[0].type === 'string'"><input v-model="structured" type="checkbox" /> {{ text('自动解析 JSON', 'Auto-parse JSON') }}</label>
      <label><input v-model="different" type="checkbox" /> {{ text('只看不同', 'Differences only') }}</label>
    </div>
    <p v-if="pair[0].type === 'string'">{{ result.json ? text('JSON 结构', 'JSON structure') : text('原始文本', 'Raw text') }} · {{ result.rawDifferent ? text('原文不同', 'Raw text differs') : text('原文相同', 'Identical text') }}</p>
    <p v-if="!filtered.length">{{ result.json ? text('JSON 结构与值无差异', 'No JSON structure or value differences') : text('内容无差异', 'No content differences') }}</p>
    <template v-else>
      <div :key="page" class="table-wrap">
        <table>
          <thead><tr><th>{{ text('状态', 'Status') }}</th><th>{{ text('路径 / 成员', 'Path / member') }}</th><th>{{ leftLabel || text('左侧', 'Left') }}</th><th>{{ rightLabel || text('右侧', 'Right') }}</th></tr></thead>
          <tbody><tr v-for="(row, i) in visible" :key="i" :class="row.status">
            <td>{{ labels[row.status] }}</td><td>{{ row.id }}</td><td>{{ row.left ?? '—' }}</td><td>{{ row.right ?? '—' }}</td>
          </tr></tbody>
        </table>
      </div>
      <footer>
        <span>{{ text('长文本仅展示片段，比较使用完整值。', 'Long text is previewed; full values are compared.') }}</span>
        <button :disabled="!page" :aria-label="text('上一页', 'Previous page')" @click="page--">‹</button>
        {{ page + 1 }} / {{ pages }}
        <button :disabled="page + 1 >= pages" :aria-label="text('下一页', 'Next page')" @click="page++">›</button>
      </footer>
    </template>
  </template>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from '../../i18n/index.js'
import { compareSnapshots, previewRow } from '../../utils/keyCompare.js'

const props = defineProps({ pair: { type: Array, required: true }, leftLabel: String, rightLabel: String })
const { lang } = useI18n()
const text = (zh, en) => lang.value === 'en' ? en : zh
const labels = computed(() => ({ added: text('新增', 'Added'), removed: text('移除', 'Removed'), changed: text('修改', 'Changed'), same: text('相同', 'Same') }))
const different = ref(true)
const structured = ref(true)
const result = computed(() => compareSnapshots(...props.pair, structured.value))
const filtered = computed(() => different.value ? result.value.rows.filter(r => r.status !== 'same') : result.value.rows)
const page = ref(0)
const pages = computed(() => Math.ceil(filtered.value.length / 50))
const visible = computed(() => filtered.value.slice(page.value * 50, page.value * 50 + 50).map(previewRow))
watch([different, structured, () => props.pair], () => { page.value = 0 })
</script>

<style scoped>
footer, .summary, label { display: flex; align-items: center; gap: 8px; }
p, footer { color: var(--sub); font-size: 12px; }
button, label { cursor: pointer; }
button { font: inherit; color: inherit; background: var(--bg); padding: 6px 9px; border: 1px solid var(--edge); border-radius: 7px; }
button:hover { border-color: #4f83ef; }
button:disabled { cursor: default; opacity: .5; }
.summary { flex-wrap: wrap; gap: 14px; }
.summary label:first-of-type, footer button:first-of-type { margin-left: auto; }
.table-wrap { margin: 12px 0; overflow: auto; max-height: 40vh; border: 1px solid var(--edge); border-radius: 8px; }
table { width: 100%; table-layout: fixed; border-spacing: 0; font-size: 12px; text-align: left; }
th, td { padding: 8px; vertical-align: top; border-bottom: 1px solid var(--edge); }
th { position: sticky; top: 0; background: var(--soft); }
th:first-child { width: 68px; }
th:nth-child(2) { width: 22%; }
td:not(:first-child) { font-family: monospace; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
.changed { background: #eab30814; }
.added { background: #10b98118; }
.removed { background: #ef444418; }
</style>
