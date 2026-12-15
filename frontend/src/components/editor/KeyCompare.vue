<template>
  <Teleport to="body">
    <div class="compare-mask" :class="{ dark: ['dark', 'geek'].includes(settings.themeMode) }" @click.self="emit('close')">
      <section ref="dialog" role="dialog" aria-modal="true" aria-labelledby="compare-title" @keydown.tab="trapFocus">
        <header>
          <h3 id="compare-title">{{ text('Key 对比', 'Compare keys') }}</h3>
          <button @click="emit('close')">{{ text('关闭', 'Close') }}</button>
        </header>
        <p>{{ text('只读 · 比较服务端数据，不包含草稿。两侧分别读取，非同一时刻快照。', 'Read-only · Reads each side separately from Redis, not drafts or a synchronized snapshot.') }}</p>
        <form @submit.prevent="compare">
          <div class="source">
            <b>{{ text('左侧 · 当前 Key', 'Left · Current key') }}</b>
            <span>{{ connectionName(source) }} · DB {{ db }}</span>
            <code>{{ keyName }}</code>
          </div>
          <div class="target">
            <b>{{ text('右侧 · 已连接实例', 'Right · Connected instances') }}</b>
            <div class="line">
              <select v-model="targetID" :aria-label="text('右侧连接', 'Right connection')">
                <option v-for="item in connected" :key="item.id" :value="item.id">{{ connectionName(item) }}</option>
              </select>
              <label>DB <input v-model.number="targetDB" type="number" min="0" max="4095" required :disabled="target?.is_cluster" /></label>
            </div>
            <input ref="keyInput" v-model="targetKey" required :aria-label="text('右侧 Key', 'Right key')" placeholder="Key" spellcheck="false" />
          </div>
          <div class="actions">
            <span>{{ same ? text('请选择其他连接、DB 或输入另一个 Key。', 'Change the connection, DB or key.') : text('每侧上限：1 MiB / 5,000 项，含 Stream 字段。', 'Per side: 1 MiB / 5,000 items including stream fields.') }}</span>
            <button class="primary" :disabled="!valid || loading">{{ loading ? text('读取中…', 'Reading…') : text('对比', 'Compare') }}</button>
          </div>
        </form>
        <p v-if="error" role="alert">{{ text('读取失败，请检查连接、数据库和读取权限。', 'Read failed. Check the connection, database and read permissions.') }}</p>
        <template v-if="pair">
          <div class="meta">
            <div v-for="(side, i) in pair" :key="i">
              <b :class="{ highlight: pair[0].type !== pair[1].type }">{{ side.type }}</b>
              <span v-if="side.state === 'ok'" :class="{ highlight: pair[0].ttl !== pair[1].ttl }">TTL {{ ttl(side.ttl) }}</span>
              <span v-else role="alert">{{ reason(side.state) }}</span>
            </div>
          </div>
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
                  <thead><tr><th>{{ text('状态', 'Status') }}</th><th>{{ text('路径 / 成员', 'Path / member') }}</th><th>{{ text('左侧', 'Left') }}</th><th>{{ text('右侧', 'Right') }}</th></tr></thead>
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
      </section>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { readKeyForCompare } from '../../api/keyCompare.js'
import { useI18n } from '../../i18n/index.js'
import { useConnectionsStore } from '../../stores/connections.js'
import { useSettingsStore } from '../../stores/settings.js'
import { compareSnapshots, previewRow } from '../../utils/keyCompare.js'
import { registerEscapeHandler } from '../../utils/shortcuts.js'

const props = defineProps({ connId: { type: String, required: true }, db: { type: Number, required: true }, keyName: { type: String, required: true } })
const emit = defineEmits(['close'])
const settings = useSettingsStore()
const connections = useConnectionsStore()
const { lang } = useI18n()
const text = (zh, en) => lang.value === 'en' ? en : zh
const labels = computed(() => ({ added: text('新增', 'Added'), removed: text('移除', 'Removed'), changed: text('修改', 'Changed'), same: text('相同', 'Same') }))
const ttl = seconds => seconds === -1 ? text('永久', 'Persistent') : seconds === 0 ? '<1s' : `${seconds}s`
function reason(state) {
  if (state === 'missing') return text('Key 不存在', 'Key missing')
  if (state === 'binary') return text('含非 UTF-8 数据', 'Non-UTF-8 data')
  if (state === 'limit') return text('超过大小、内存或条数限制', 'Size, memory or item limit exceeded')
  if (state === 'unsupported') return text('不支持此类型', 'Unsupported type')
  return text('读取未完成，请检查大小限制、权限及并发修改。', 'Incomplete read. Check size limits, permissions and concurrent changes.')
}

const targetID = ref(props.connId)
const targetDB = ref(props.db)
const targetKey = ref(props.keyName)
const connected = computed(() => connections.connections.filter(c => connections.isConnected(c.id)))
const source = computed(() => connected.value.find(c => c.id === props.connId))
const target = computed(() => connected.value.find(c => c.id === targetID.value))
watch(targetID, () => { targetDB.value = target.value?.is_cluster ? 0 : Number(target.value?.db || 0) })
const connectionName = c => [c?.group, c?.name].filter(Boolean).join(' / ') || text('未连接', 'Disconnected')
const same = computed(() => props.connId === targetID.value && props.db === targetDB.value && props.keyName === targetKey.value)
const valid = computed(() => source.value && target.value && !same.value && targetKey.value && Number.isInteger(targetDB.value) && targetDB.value >= 0 && targetDB.value <= 4095)
const loading = ref(false)
const error = ref(false)
const different = ref(true)
const structured = ref(true)
const pair = shallowRef(null)
const result = computed(() => pair.value && compareSnapshots(...pair.value, structured.value))
const filtered = computed(() => different.value ? result.value.rows.filter(r => r.status !== 'same') : result.value.rows)
const page = ref(0)
const pages = computed(() => Math.ceil(filtered.value.length / 50))
const visible = computed(() => filtered.value.slice(page.value * 50, page.value * 50 + 50).map(previewRow))
watch([different, structured, pair], () => { page.value = 0 })

let sequence = 0
function reset() {
  sequence++
  pair.value = null
  error.value = false
  loading.value = false
}
watch([targetID, targetDB, targetKey, source, target], reset, { flush: 'sync' })
watch(() => [props.connId, props.db, props.keyName], () => { reset(); emit('close') })
async function compare() {
  if (!valid.value || loading.value) return
  reset()
  const request = sequence
  loading.value = true
  try {
    const snapshots = await Promise.all([
      readKeyForCompare(props.connId, props.db, props.keyName),
      readKeyForCompare(targetID.value, targetDB.value, targetKey.value),
    ])
    if (request === sequence) pair.value = snapshots
  } catch {
    if (request === sequence) error.value = true
  } finally {
    if (request === sequence) loading.value = false
  }
}

const dialog = ref(null)
const keyInput = ref(null)
const previous = typeof document === 'undefined' ? null : document.activeElement
let disposeEscape
function trapFocus(event) {
  const controls = dialog.value.querySelectorAll('button:enabled, input:enabled, select:enabled')
  const first = controls[0], last = controls[controls.length - 1]
  if (document.activeElement === (event.shiftKey ? first : last)) {
    event.preventDefault()
    const next = event.shiftKey ? last : first
    next?.focus()
  }
}
onMounted(() => {
  disposeEscape = registerEscapeHandler(() => emit('close'))
  keyInput.value?.focus()
  keyInput.value?.select()
})
onBeforeUnmount(() => { sequence++; disposeEscape?.(); previous?.focus?.() })
</script>

<style scoped>
.compare-mask { --bg: #fff; --fg: #1e293b; --sub: #53647b; --edge: #cbd5e1; --soft: #f1f5f9; --warn: #b45309; position: fixed; inset: 0; z-index: 10020; display: grid; place-items: center; background: #0008; }
.dark { --bg: #17202e; --fg: #e2e8f0; --sub: #b4c2d6; --edge: #465469; --soft: #222f42; --warn: #fbbf24; color-scheme: dark; }
section { width: min(1050px, 94vw); max-height: 92vh; box-sizing: border-box; padding: 20px; overflow: auto; background: var(--bg); color: var(--fg); font-size: 13px; border-radius: var(--radius-lg, 14px); box-shadow: 0 20px 60px #0005; }
header, footer, .line, .summary, .actions, label, .meta div { display: flex; align-items: center; gap: 8px; }
header, .actions { justify-content: space-between; }
h3 { margin: 0; font-size: 17px; }
p, footer, .actions { color: var(--sub); font-size: 12px; }
form, .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.source, .target { display: grid; align-content: start; grid-template-columns: minmax(0, 1fr); gap: 9px; background: var(--soft); padding: 12px; border-radius: 10px; overflow-wrap: anywhere; }
code { white-space: pre-wrap; max-height: 64px; overflow: auto; user-select: text; }
button, input:not([type=checkbox]), select { font: inherit; color: inherit; background: var(--bg); min-width: 0; padding: 6px 9px; border: 1px solid var(--edge); border-radius: 7px; }
select { flex: 1; }
input[type=number] { width: 72px; }
button, label { cursor: pointer; }
button:hover { border-color: #4f83ef; }
button:disabled { cursor: default; opacity: .5; }
.primary { background: #2563eb; color: white; border: none; padding: 8px 22px; }
.actions { grid-column: 1 / -1; }
.meta { border-top: 1px solid var(--edge); margin-top: 14px; padding: 12px 0; }
.meta div, .summary { flex-wrap: wrap; gap: 14px; }
.highlight, [role=alert] { color: var(--warn); }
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
