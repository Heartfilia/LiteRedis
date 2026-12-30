<template>
  <form class="ttl-form" novalidate @submit.prevent="submit" @keydown.esc.stop="!batch && cancel()">
    <div v-if="!batch" class="ttl-heading">
      <strong>{{ t('keyTree.batchTTL') }}</strong>
      <span v-if="initialSeconds >= 0">{{ labels.current }} {{ initialSeconds }} s</span>
      <span v-else-if="initialSeconds === -1">{{ labels.current }} {{ t('keyEditor.permanent') }}</span>
    </div>
    <fieldset :disabled="saving || disabled">
      <div class="ttl-modes">
        <button v-for="(title, id) in labels.modes" :key="id" type="button"
          :aria-pressed="mode === id" @click="mode = id">{{ title }}</button>
      </div>
      <template v-if="mode === 'relative'">
        <div class="ttl-duration">
          <input ref="amountInput" v-model="amount" class="ttl-input" :class="{ 'more-input': batch }"
            type="text" inputmode="numeric" autocomplete="off" :aria-label="labels.modes.relative" />
          <select v-model="unit" :aria-label="labels.unit">
            <option v-for="(_, id) in TTL_UNITS" :key="id" :value="id">{{ labels.units[id] }}</option>
          </select>
        </div>
        <div class="ttl-presets">
          <button v-for="[n, u] in presets" :key="n + u" type="button"
            @click="amount = n; unit = u">{{ n }}{{ labels.short[u] }}</button>
        </div>
      </template>
      <template v-else-if="mode === 'at'">
        <div class="ttl-at">
          <label>{{ labels.date }}
            <input v-model="localDate" type="date" />
          </label>
          <div class="ttl-time" role="group" :aria-label="labels.time">
            <span>{{ labels.time }}</span>
            <div class="clock-fields" @paste="pasteClock">
              <template v-for="(part, i) in labels.parts" :key="i">
                <span v-if="i" aria-hidden="true">:</span>
                <input v-model="clock[i]" type="text" autocomplete="off" inputmode="numeric" maxlength="2"
                  :aria-label="part" :placeholder="['HH', 'MM', 'SS'][i]" @focus="$event.target.select()"
                  @click="$event.target.select()" @input="advanceClock($event, i)" @blur="padClock(i)" />
              </template>
            </div>
          </div>
        </div>
        <span>{{ labels.local }}</span>
      </template>
      <span v-else>{{ labels.persist }}</span>
      <div v-if="error" class="ttl-error" role="alert">{{ error }}</div>
      <div class="ttl-actions">
        <button type="button" :class="batch ? 'more-btn ghost' : 'ttl-popover-btn'" @click="cancel">{{ t('keyEditor.cancel') }}</button>
        <button type="submit" :class="batch ? 'more-btn' : 'ttl-popover-btn'">{{ submitLabel }}</button>
      </div>
    </fieldset>
  </form>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from '../../i18n/index.js'
import { editResultMessage } from '../../utils/editSafety.js'
import { resolveTTL, TTL_UNITS } from '../../utils/ttl.js'
import { useConnectionsStore } from '../../stores/connections.js'

const props = defineProps({
  initialSeconds: { type: Number, default: -2 },
  batch: Boolean,
  disabled: Boolean,
  save: { type: Function, required: true },
})
const emit = defineEmits(['close'])
const { t, lang } = useI18n()
const connectionsStore = useConnectionsStore()
const labels = computed(() => lang.value === 'en' ? {
  current: 'Current:', modes: { relative: 'Duration', at: 'Date & time', permanent: 'Permanent' },
  date: 'Date', time: 'Time (24h)', parts: ['Hour', 'Minute', 'Second'],
  unit: 'Unit', units: { s: 'Seconds', m: 'Minutes', h: 'Hours', d: 'Days' }, short: { m: 'm', h: 'h', d: 'd' },
  local: 'Local time · converted to seconds on submit', persist: 'Remove the expiry and keep the data.',
  invalid: 'Enter a positive whole number (up to 9,223,372,036 seconds).',
  invalidTime: 'Choose a valid future local time within the TTL limit.',
  partial: 'Not all TTL updates were confirmed. Refresh to verify before retrying.',
} : {
  current: '当前：', modes: { relative: '相对时间', at: '指定时间', permanent: '永久有效' },
  date: '日期', time: '时间（24 小时制）', parts: ['时', '分', '秒'],
  unit: '单位', units: { s: '秒', m: '分钟', h: '小时', d: '天' }, short: { m: '分', h: '时', d: '天' },
  local: '本地时间，提交时换算为剩余秒数', persist: '移除过期时间，保留数据。',
  invalid: '请输入正整数，最多 9,223,372,036 秒。',
  invalidTime: '请选择有效且未超出 TTL 上限的未来本地时间。',
  partial: '未能确认全部 Key 的 TTL 已更新，请刷新核实后再操作。',
})
const presets = [['1', 'm'], ['5', 'm'], ['30', 'm'], ['1', 'h'], ['1', 'd'], ['7', 'd']]
const mode = ref('relative')
const amount = ref(props.initialSeconds > 0 ? String(props.initialSeconds) : '')
const unit = ref('s')
// Keep the native calendar confined to the date. WebViews differ in whether
// their native time picker exposes seconds, so use a 24-hour numeric clock.
const localDate = ref('')
const clock = ref(['', '', '00'])
const localTime = computed(() => {
  if (!clock.value.every(part => /^\d{1,2}$/.test(part))) return ''
  return `${localDate.value}T${clock.value.map(part => part.padStart(2, '0')).join(':')}`
})
const amountInput = ref(null)
const saving = ref(false)
const submitLabel = computed(() => props.batch
  ? t(saving.value || props.disabled ? 'keyTree.prefixChecking' : 'keyTree.prefixCheck')
  : t(saving.value ? 'keyEditor.saving' : 'keyTree.confirm'))
const error = ref('')
let closed = false
onMounted(() => amountInput.value?.select())
onBeforeUnmount(() => { closed = true })
watch([mode, amount, unit, localDate, clock], () => { error.value = '' }, { deep: true })

function padClock(i) {
  if (/^\d$/.test(clock.value[i])) clock.value[i] = '0' + clock.value[i]
}

function advanceClock(event, i) {
  if (event.isComposing || event.inputType !== 'insertText' || i === 2) return
  const input = event.target
  if (/^\d{2}$/.test(input.value) && Number(input.value) <= (i === 0 ? 23 : 59)) {
    input.parentElement.querySelectorAll('input')[i + 1].focus()
  }
}

function pasteClock(event) {
  const text = event.clipboardData?.getData('text/plain')?.trim()
  if (!text || /^\d{1,2}$/.test(text)) return
  event.preventDefault()
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text)
  if (match) clock.value = [match[1].padStart(2, '0'), match[2], match[3] ?? '00']
}

function cancel() {
  if (!saving.value) emit('close')
}

async function submit() {
  if (saving.value || props.disabled) return
  const draft = { mode: mode.value, amount: amount.value, unit: unit.value, localTime: localTime.value }
  const invalid = mode.value === 'at' ? labels.value.invalidTime : labels.value.invalid
  const seconds = resolveTTL(draft)
  if (seconds === null) {
    error.value = invalid
    return
  }
  saving.value = true
  error.value = ''
  try {
    // Keep the chosen date intact while a production or draft confirmation is open.
    const result = await props.save(draft.mode === 'at' ? draft : seconds)
    if (result?.cancelled || (result?.stale && result.success)) return
    if (result?.success) {
      emit('close')
      return
    }
    if (result?.code === 'invalid_ttl') error.value = invalid
    else if (result?.code === 'incomplete_ttl') error.value = labels.value.partial
    else error.value = editResultMessage(result)
  } catch (e) {
    error.value = e?.message || t('keyEditor.saveFailed')
  } finally {
    saving.value = false
    if (closed && error.value) connectionsStore.showGlobalToast(error.value, false)
  }
}
</script>

<style scoped>
.ttl-form {
  width: min(304px, calc(100vw - 24px));
  max-height: min(60vh, 360px);
  overflow: auto;
  padding: 12px;
  color: var(--surface-muted);
  font-size: 12px;
}
.ttl-heading, .ttl-actions, .ttl-duration, .ttl-modes, .ttl-presets { display: flex; align-items: center; gap: 5px; }
.ttl-heading { justify-content: space-between; margin-bottom: 10px; }
.ttl-heading strong { color: var(--surface-text); font-size: 13px; }
fieldset { display: grid; gap: 10px; padding: 0; margin: 0; min-width: 0; border: 0; }
.ttl-form button, .ttl-form input, .ttl-form select {
  min-width: 0;
  height: 29px;
  border: 1px solid var(--surface-border);
  border-radius: var(--radius-sm);
  padding: 0 8px;
  color: var(--surface-text);
  background: var(--surface-raised);
  font: inherit;
}
.ttl-form input { width: 100%; }
.ttl-at { display: grid; grid-template-columns: minmax(0, 1fr) minmax(116px, .9fr); gap: 10px; }
.ttl-at label, .ttl-time { display: grid; min-width: 0; gap: 5px; }
.ttl-at input[type=date] { padding: 0 5px; }
.clock-fields {
  display: flex; align-items: center; justify-content: space-evenly; padding: 0 3px; height: 29px;
  background: var(--surface-raised); border: 1px solid var(--surface-border); border-radius: var(--radius-sm);
}
.clock-fields:focus-within { border-color: var(--ui-accent); box-shadow: var(--ui-focus); }
.clock-fields input {
  flex: 1; max-width: 44px; height: 23px; padding: 0; border: 0; text-align: center;
  font: 13px var(--ui-code); font-variant-numeric: tabular-nums;
}
.clock-fields input:focus { outline: none; background: var(--ui-selected); }
.ttl-form select { flex: 0 0 94px; }
.ttl-form button { white-space: nowrap; cursor: pointer; }
.ttl-form button:hover:not(:disabled) { border-color: #60a5fa; }
.ttl-form button:disabled { opacity: 0.6; cursor: default; }
.ttl-modes { padding: 3px; border-radius: var(--radius-md); background: var(--surface-inset); }
.ttl-modes button, .ttl-presets button { flex: 1; padding: 0 2px; background: transparent; }
.ttl-modes button { border-color: transparent; color: var(--surface-muted); }
.ttl-modes button[aria-pressed="true"] { background: var(--surface-raised); color: var(--surface-text); box-shadow: var(--shadow-sm); }
.ttl-presets button { height: 24px; font-size: 11px; }
.ttl-actions { justify-content: flex-end; gap: 8px; }
.ttl-actions button { min-width: 60px; }
.ttl-actions button[type="submit"] { background: #2563eb; border-color: #2563eb; color: white; }
.ttl-error { color: #b91c1c; line-height: 1.45; overflow-wrap: anywhere; }
.theme-dark .ttl-error { color: #fca5a5; }
.theme-dark .ttl-form { color-scheme: dark; }
</style>
