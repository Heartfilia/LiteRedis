<template>
  <div class="connection-form" :class="`theme-${settingsStore.themeMode || 'light'}`">
    <div class="form-scroll">
      <h3>{{ isEdit ? t('connManager.editConn') : t('connManager.newConn') }}</h3>

      <div class="identity-row">
        <div class="form-group">
          <label for="connection-name">{{ t('connManager.nameRequired') }}</label>
          <input id="connection-name" v-model="form.name" type="text" placeholder="My Redis" />
        </div>
        <div class="form-group">
          <label for="connection-group">{{ t('connManager.groupOptional') }}</label>
          <input
            id="connection-group"
            v-model="form.group"
            type="text"
            :placeholder="t('connManager.groupPlaceholder')"
            @focus="showGroupSuggestions = true"
            @blur="hideGroupSuggestions"
          />
          <div v-if="showGroupSuggestions && filteredGroups.length" class="group-suggestions">
            <button
              v-for="g in filteredGroups"
              :key="g"
              type="button"
              class="group-suggestion-item"
              @mousedown.prevent="selectGroup(g)"
            >{{ g }}</button>
          </div>
        </div>
      </div>
      <div class="form-group">
        <label for="connection-environment">{{ t('environment.label') }}</label>
        <select id="connection-environment" v-model="form.environment" class="environment-select" aria-describedby="connection-environment-hint">
          <option value="">{{ t('environment.unspecified') }}</option>
          <option value="development">{{ t('environment.development') }}</option>
          <option value="staging">{{ t('environment.staging') }}</option>
          <option value="production">{{ t('environment.production') }}</option>
        </select>
        <div id="connection-environment-hint" class="field-hint">{{ t('environment.hint') }}</div>
      </div>

      <div class="identity-row connection-options">
        <div class="form-group toggle-row">
          <label for="cluster-enabled">{{ t('connManager.clusterMode') }}</label>
          <input id="cluster-enabled" type="checkbox" v-model="form.isCluster" />
        </div>
        <div class="form-group toggle-row">
          <label for="connection-readonly">{{ t('connManager.readOnly') }}</label>
          <input id="connection-readonly" type="checkbox" v-model="form.readOnly" />
        </div>
      </div>
      <div class="field-hint">{{ t('connManager.readOnlyHint') }}</div>

      <template v-if="!form.isCluster">
        <div class="form-row">
          <div class="form-group flex1">
            <label for="redis-host">{{ t('connManager.host') }} *</label>
            <input id="redis-host" v-model="form.host" type="text" placeholder="127.0.0.1" />
          </div>
          <div class="form-group w100">
            <label for="redis-port">{{ t('connManager.port') }}</label>
            <input id="redis-port" v-model.number="form.port" type="number" placeholder="6379" min="1" max="65535" />
          </div>
          <div class="form-group w80">
            <label for="redis-db">{{ t('connManager.dbIndex') }}</label>
            <input id="redis-db" v-model.number="form.db" type="number" min="0" max="15" placeholder="0" />
          </div>
        </div>
      </template>

      <template v-else>
        <div class="form-group">
          <label>{{ t('connManager.clusterAddrsLabel') }}</label>
          <textarea v-model="clusterAddrsText" rows="4" placeholder="127.0.0.1:7000&#10;127.0.0.1:7001&#10;127.0.0.1:7002" />
        </div>
        <div class="form-group toggle-row cluster-scan-toggle">
          <label>{{ t('connManager.allowClusterScan') }}</label>
          <input type="checkbox" v-model="form.allowClusterScan" />
        </div>
        <div class="field-hint">{{ t('connManager.allowClusterScanHint') }}</div>
        <div class="field-hint field-hint-warning">{{ t('connManager.allowClusterScanWarning') }}</div>
      </template>

      <div class="identity-row">
        <div class="form-group">
          <label for="redis-username">{{ t('connManager.username') }}</label>
          <input id="redis-username" v-model="form.username" type="text" :placeholder="t('connManager.usernamePlaceholder')" autocomplete="off" />
        </div>
        <div class="form-group">
          <label for="redis-password">{{ t('connManager.password') }}</label>
          <input id="redis-password" v-model="form.password" type="password" :placeholder="t('connManager.passwordPlaceholder')" />
        </div>
      </div>

      <div class="tls-section">
        <div class="form-group toggle-row">
          <label>{{ t('connManager.tlsEnabled') }}</label>
          <input type="checkbox" v-model="form.tlsEnabled" />
        </div>

        <template v-if="form.tlsEnabled">
          <div class="tls-panel">
            <div class="form-group toggle-row">
              <label>{{ t('connManager.tlsSkipVerify') }}</label>
              <input type="checkbox" v-model="form.tlsSkipVerify" />
            </div>
            <div class="field-hint">{{ t('connManager.tlsSkipVerifyHint') }}</div>
            <div class="form-group">
              <label>{{ t('connManager.tlsCaFile') }}</label>
              <input v-model="form.tlsCaFile" type="text" :placeholder="t('connManager.tlsCaFilePlaceholder')" />
            </div>
          </div>
        </template>
      </div>

      <div class="proxy-section">
        <div class="form-group toggle-row">
          <label>{{ t('connManager.proxyEnabled') }}</label>
          <input type="checkbox" v-model="form.proxyEnabled" />
        </div>

        <template v-if="form.proxyEnabled">
          <div class="proxy-panel">
            <div class="form-group">
              <label>{{ t('connManager.proxyUrl') }}</label>
              <input
                v-model="form.proxyUrl"
                type="text"
                :placeholder="t('connManager.proxyUrlPlaceholder')"
              />
            </div>
          </div>
        </template>
      </div>

      <div class="ssh-section">
        <div class="form-group toggle-row">
          <label>{{ t('connManager.sshEnabled') }}</label>
          <input type="checkbox" v-model="form.sshEnabled" />
        </div>

        <div v-if="form.sshEnabled" class="ssh-panel">
          <label for="redis-ssh-profile">{{ t('connManager.sshAccount') }}</label>
          <select id="redis-ssh-profile" :value="form.sshProfileId" @change="selectSSHProfile">
            <option value="" disabled>{{ t('connManager.sshChoose') }}</option>
            <option v-if="form.sshProfileId && !selectedSSHProfile" :value="form.sshProfileId" disabled>{{ t('connManager.sshMissing') }}</option>
            <option v-for="profile in sshProfilesStore.profiles" :key="profile.id" :value="profile.id">{{ profile.name }}</option>
            <option value="__create_ssh__">＋ {{ t('connManager.sshCreate') }}</option>
          </select>
          <p v-if="selectedSSHProfile" class="field-hint">{{ selectedSSHProfile.ssh.user }}@{{ selectedSSHProfile.ssh.host }}:{{ selectedSSHProfile.ssh.port }}</p>
          <p v-if="sshProfilesStore.error" class="test-msg err" role="alert">{{ sshProfilesStore.error }}</p>
        </div>
      </div>

      <div class="icon-color-section">
        <div class="form-group">
          <label>{{ t('connManager.iconColor') }}</label>
          <div class="icon-color-card">
            <div class="icon-color-preview">
              <span class="icon-preview-badge" :class="{ 'icon-preview-badge-text': previewIconCompact }" :style="{ background: previewIconColor }">
                <span class="icon-lines">
                  <span v-for="(line, index) in previewIconLines" :key="index">{{ line }}</span>
                </span>
              </span>
              <div class="icon-preview-text">
                <div class="icon-preview-title">{{ t('connManager.iconPreview') }}</div>
                <div class="icon-preview-subtitle">
                  {{ normalizedIconColor ? normalizedIconColor.toUpperCase() : t('connManager.iconDefault') }}
                </div>
              </div>
            </div>
            <div class="icon-color-row">
              <input v-model="form.iconColor" class="icon-color-picker" type="color" />
              <input
                v-model="form.iconColor"
                class="icon-color-text"
                type="text"
                placeholder="#5C7F9E"
              />
              <button type="button" class="btn-secondary btn-color-reset" @click="form.iconColor = ''">
                {{ t('connManager.iconDefault') }}
              </button>
            </div>
            <div class="icon-text-row">
              <input
                class="icon-text-input"
                type="text"
                :value="form.iconText"
                maxlength="4"
                placeholder="AB"
                @input="form.iconText = normalizeIconText($event.target.value)"
              />
              <button type="button" class="btn-secondary btn-color-reset" @click="form.iconText = ''">
                {{ t('connManager.iconAuto') }}
              </button>
            </div>
            <div class="field-hint">{{ t('connManager.iconHint') }}</div>
            <div class="icon-color-swatches">
              <button
                v-for="color in ICON_COLOR_PRESETS"
                :key="color"
                type="button"
                class="icon-swatch"
                :aria-label="color"
                :class="{ active: normalizedIconColor === color }"
                :style="{ background: color }"
                @click="form.iconColor = color"
              />
            </div>
          </div>
          <div class="field-hint">{{ t('connManager.iconColorHint') }}</div>
        </div>
      </div>
      <ConnectionDiagnosis :config="{ ...buildCfg(), ssh: form.sshEnabled ? selectedSSHProfile?.ssh || null : null }" />
    </div>

    <div class="form-actions">
      <button class="btn-secondary" @click="$emit('cancel')">{{ t('connManager.cancel') }}</button>
      <button class="btn-secondary" :class="{ 'error-flash': testErrorFlashing }" :disabled="testing" @click="handleTest">
        {{ testing ? t('connManager.testing') : t('connManager.testConn') }}
      </button>
      <button class="btn-primary" :disabled="saving || !isDirty" :class="{ disabled: saving || !isDirty, 'success-flash': saveFlashing, 'error-flash': saveErrorFlashing }" @click="handleSave">
        {{ saving ? t('connManager.saving') : t('connManager.save') }}
      </button>
    </div>
    <div class="form-messages">
      <div v-if="testMsg" :class="['test-msg', testOk ? 'ok' : 'err']">{{ testMsg }}</div>
      <div v-if="saveOkMsg" class="test-msg ok">{{ saveOkMsg }}</div>
      <div v-if="saveMsg" class="test-msg err">{{ saveMsg }}</div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, watch, computed } from 'vue'
import { useConnectionsStore } from '../../stores/connections.js'
import { useSettingsStore } from '../../stores/settings.js'
import { useI18n } from '../../i18n/index.js'
import { formatDebugMessage } from '../../utils/debug.js'
import { connectionIconCompact, connectionIconLines, normalizeIconText } from '../../utils/iconText.js'
import { useSSHProfilesStore } from '../../stores/sshProfiles.js'
import ConnectionDiagnosis from './ConnectionDiagnosis.vue'
const props = defineProps({
  connection: { type: Object, default: null },
  createdSSHProfileId: { type: String, default: '' },
})
const emit = defineEmits(['cancel', 'saved', 'create-ssh'])

const connectionsStore = useConnectionsStore()
const settingsStore = useSettingsStore()
const sshProfilesStore = useSSHProfilesStore()
const { t } = useI18n()

const isEdit = computed(() => !!props.connection?.id)
const existingGroups = computed(() => Object.keys(connectionsStore.groupedConnections).filter(g => g))
const filteredGroups = computed(() => {
  const keyword = form.group.trim().toLowerCase()
  if (!keyword) return existingGroups.value
  return existingGroups.value.filter(g => g.toLowerCase().includes(keyword))
})
const ICON_COLOR_PRESETS = [
  '#5c7f9e', '#6e8c6a', '#8a6a7a', '#7a6e8a',
  '#8a7a5a', '#5a7a7a', '#d97706', '#2563eb',
]

const defaultForm = () => ({
  id: '',
  name: '',
  sort_order: 0,
  group: '',
  environment: '',
  host: '127.0.0.1',
  port: 6379,
  username: '',
  password: '',
  tlsEnabled: false,
  tlsSkipVerify: false,
  tlsCaFile: '',
  readOnly: false,
  db: 0,
  isCluster: false,
  allowClusterScan: false,
  clusterAddrs: [],
  proxyEnabled: false,
  proxyUrl: '',
  iconColor: '',
  iconText: '',
  sshEnabled: false,
  sshProfileId: '',
})

const form = reactive(defaultForm())
const clusterAddrsText = ref('')
const initialSnapshot = ref('')
const showGroupSuggestions = ref(false)
let hideGroupTimer = null

const normalizedIconColor = computed(() => normalizeIconColor(form.iconColor))
const previewIconColor = computed(() => normalizedIconColor.value || '#5c7f9e')
const previewIconLines = computed(() => connectionIconLines({ name: form.name, host: form.host, iconText: form.iconText }))
const previewIconCompact = computed(() => connectionIconCompact({ name: form.name, host: form.host, iconText: form.iconText }))

function clearHideGroupTimer() {
  if (hideGroupTimer) {
    clearTimeout(hideGroupTimer)
    hideGroupTimer = null
  }
}

function hideGroupSuggestions() {
  clearHideGroupTimer()
  hideGroupTimer = setTimeout(() => {
    showGroupSuggestions.value = false
    hideGroupTimer = null
  }, 120)
}

function selectGroup(group) {
  clearHideGroupTimer()
  form.group = group
  showGroupSuggestions.value = false
}

function snapshotValue() {
  return JSON.stringify({
    id: form.id || '',
    name: form.name || '',
    group: form.group || '',
    environment: form.environment || '',
    host: form.host || '',
    port: form.port || 6379,
    username: form.username || '',
    password: form.password || '',
    tlsEnabled: !!form.tlsEnabled,
    tlsSkipVerify: !!form.tlsSkipVerify,
    tlsCaFile: form.tlsCaFile || '',
    readOnly: !!form.readOnly,
    db: form.db || 0,
    isCluster: !!form.isCluster,
    allowClusterScan: !!form.allowClusterScan,
    cluster_addrs: form.isCluster
      ? clusterAddrsText.value.split('\n').map(s => s.trim()).filter(Boolean)
      : [],
    proxyEnabled: !!form.proxyEnabled,
    proxyUrl: form.proxyUrl || '',
    iconColor: form.iconColor || '',
    iconText: normalizeIconText(form.iconText),
    sshEnabled: !!form.sshEnabled,
    sshProfileId: form.sshProfileId,
  })
}

const isDirty = computed(() => snapshotValue() !== initialSnapshot.value)

// These refs must exist before the immediate connection watcher resets them.
const saveOkMsg = ref('')
const saveMsg = ref('')
const selectedSSHProfile = computed(() => sshProfilesStore.profiles.find(p => p.id === form.sshProfileId))
function selectSSHProfile(event) {
  if (event.target.value === '__create_ssh__') {
    event.target.value = form.sshProfileId
    emit('create-ssh')
  } else {
    form.sshProfileId = event.target.value
  }
}
watch(() => props.createdSSHProfileId, id => {
  if (id) { form.sshProfileId = id; form.sshEnabled = true }
})

watch(() => props.connection, (conn) => {
  if (conn) {
    Object.assign(form, {
      ...defaultForm(),
      ...conn,
      group: conn.group || '',
      environment: conn.environment || '',
      isCluster: conn.isCluster ?? conn.is_cluster,
      username: conn.username || '',
      tlsEnabled: conn.tlsEnabled ?? conn.tls_enabled ?? false,
      tlsSkipVerify: conn.tlsSkipVerify ?? conn.tls_skip_verify ?? false,
      tlsCaFile: conn.tlsCaFile ?? conn.tls_ca_file ?? '',
      readOnly: conn.readOnly ?? conn.read_only ?? false,
      allowClusterScan: conn.allowClusterScan ?? conn.allow_cluster_scan ?? false,
      proxyEnabled: conn.proxyEnabled ?? conn.proxy_enabled,
      proxyUrl: conn.proxyUrl ?? conn.proxy_url ?? '',
      iconColor: conn.iconColor ?? conn.icon_color ?? '',
      iconText: conn.iconText ?? conn.icon_text ?? '',
      sshEnabled: conn.sshEnabled ?? conn.ssh_enabled ?? false,
      sshProfileId: conn.ssh_profile_id || '',
    })
    clusterAddrsText.value = (conn.clusterAddrs || conn.cluster_addrs || []).join('\n')
  } else {
    Object.assign(form, defaultForm())
    clusterAddrsText.value = ''
  }
  showGroupSuggestions.value = false
  clearHideGroupTimer()
  saveOkMsg.value = ''
  saveMsg.value = ''
  initialSnapshot.value = snapshotValue()
}, { immediate: true })

const testing = ref(false)
const saving = ref(false)
const testMsg = ref('')
const testOk = ref(false)
const saveFlashing = ref(false)
const saveErrorFlashing = ref(false)
const testErrorFlashing = ref(false)
let saveFlashTimer = null
let saveErrorFlashTimer = null
let testErrorFlashTimer = null

function triggerSaveFlash() {
  if (saveFlashTimer) clearTimeout(saveFlashTimer)
  if (saveErrorFlashTimer) {
    clearTimeout(saveErrorFlashTimer)
    saveErrorFlashTimer = null
  }
  saveErrorFlashing.value = false
  saveFlashing.value = true
  saveFlashTimer = setTimeout(() => {
    saveFlashing.value = false
    saveFlashTimer = null
  }, 1100)
}

function triggerSaveErrorFlash() {
  if (saveErrorFlashTimer) clearTimeout(saveErrorFlashTimer)
  if (saveFlashTimer) {
    clearTimeout(saveFlashTimer)
    saveFlashTimer = null
  }
  saveFlashing.value = false
  saveErrorFlashing.value = true
  saveErrorFlashTimer = setTimeout(() => {
    saveErrorFlashing.value = false
    saveErrorFlashTimer = null
  }, 1300)
}

function triggerTestErrorFlash() {
  if (testErrorFlashTimer) clearTimeout(testErrorFlashTimer)
  testErrorFlashing.value = true
  testErrorFlashTimer = setTimeout(() => {
    testErrorFlashing.value = false
    testErrorFlashTimer = null
  }, 1300)
}

function buildCfg() {
  const cfg = {
    id: form.id,
    updated_at: props.connection?.updated_at,
    name: form.name,
    sort_order: form.sort_order || 0,
    group: form.group || '',
    environment: form.environment || '',
    host: form.host,
    port: form.port || 6379,
    username: (form.username || '').trim(),
    password: form.password,
    tls_enabled: !!form.tlsEnabled,
    tls_skip_verify: !!form.tlsSkipVerify,
    tls_ca_file: form.tlsEnabled ? (form.tlsCaFile || '').trim() : '',
    read_only: !!form.readOnly,
    db: form.db || 0,
    is_cluster: form.isCluster,
    allow_cluster_scan: !!form.allowClusterScan,
    cluster_addrs: form.isCluster
      ? clusterAddrsText.value.split('\n').map(s => s.trim()).filter(Boolean)
      : [],
    proxy_enabled: form.proxyEnabled,
    proxy_url: form.proxyEnabled ? form.proxyUrl.trim() : '',
    icon_color: normalizeIconColor(form.iconColor),
    icon_text: normalizeIconText(form.iconText),
    ssh_enabled: form.sshEnabled,
    ssh_profile_id: form.sshEnabled ? form.sshProfileId : '',
    ssh: null,
  }
  return cfg
}

function normalizeIconColor(value) {
  const color = (value || '').trim()
  if (!color) return ''
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : ''
}

async function handleTest() {
  if (form.sshEnabled && !selectedSSHProfile.value) { testOk.value = false; testMsg.value = t('connManager.sshChoose'); return }
  testMsg.value = ''
  testing.value = true
  try {
    const result = await connectionsStore.test(buildCfg())
    testOk.value = result.success
    testMsg.value = result.success
      ? '✓ ' + formatDebugMessage(result.message, t('connManager.testOk'))
      : '✗ ' + formatDebugMessage(result.message, t('connManager.testFailed'))
    if (!result.success) {
      triggerTestErrorFlash()
    }
  } catch (e) {
    testOk.value = false
    testMsg.value = '✗ ' + formatDebugMessage(e.message || String(e), t('connManager.testFailed'))
    triggerTestErrorFlash()
  } finally {
    testing.value = false
  }
}

async function handleSave() {
  if (!isDirty.value) return
  saveMsg.value = ''
  saveOkMsg.value = ''
  if (!form.name.trim()) { saveMsg.value = t('connManager.nameRequiredErr'); return }
  if (!form.isCluster && !form.host.trim()) { saveMsg.value = t('connManager.hostRequiredErr'); return }
  if (form.sshEnabled && !selectedSSHProfile.value) { saveMsg.value = t('connManager.sshChoose'); return }
  // 同一分组下名称唯一（忽略大小写与首尾空格），先在前端拦一次，省得等后端报错
  const nameKey = form.name.trim().toLowerCase()
  const groupKey = (form.group || '').trim()
  const duplicated = (connectionsStore.connections || []).some(item =>
    item.id !== form.id &&
    String(item.group || '').trim() === groupKey &&
    String(item.name || '').trim().toLowerCase() === nameKey
  )
  if (duplicated) {
    saveMsg.value = t('connManager.duplicateNameErr')
    triggerSaveErrorFlash()
    return
  }

  saving.value = true
  try {
    const result = await connectionsStore.save(buildCfg())
    if (result.success) {
      saveOkMsg.value = t('connManager.saveOk')
      triggerSaveFlash()
      initialSnapshot.value = snapshotValue()
      emit('saved')
    } else {
      saveMsg.value = formatDebugMessage(result.message, t('connManager.saveFailed'))
      triggerSaveErrorFlash()
    }
  } catch (e) {
    saveMsg.value = formatDebugMessage(e.message || String(e), t('connManager.saveFailed'))
    triggerSaveErrorFlash()
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.connection-form {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-width: 480px;
  min-height: 0;
  background: #ffffff;
  border: 1px solid #eef2f7;
  border-radius: var(--radius-lg);
  overflow: hidden;
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.04);
}
.form-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px 6px;
}
h3 {
  margin: 0 0 14px;
  padding-bottom: 10px;
  border-bottom: 1px solid #f1f5f9;
  font-size: 15px;
  color: #111827;
  font-weight: 600;
}
.form-group { margin-bottom: 12px; position: relative; }
.form-group label { display: block; font-size: 12px; color: #6b7280; margin-bottom: 4px; font-weight: 500; }
input[type=text], input[type=password], input[type=number], textarea, .ssh-panel select, .environment-select {
  width: 100%; padding: 6px 9px; border: 1px solid #d1d5db; border-radius: var(--radius-sm);
  font-size: 13px; box-sizing: border-box; outline: none; color: #1f2937;
  transition: border-color var(--motion-base);
}
.environment-select { background-color: #fff; cursor: pointer; }
input:focus, textarea:focus, .environment-select:focus { border-color: #3b82f6; box-shadow: 0 0 0 2px rgba(59,130,246,.12); }
textarea { resize: vertical; font-family: monospace; }
.group-suggestions {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  z-index: 20;
  background: #fff;
  border: 1px solid #d1d5db;
  border-radius: var(--radius-md);
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.12);
  max-height: 180px;
  overflow-y: auto;
}
.group-suggestion-item {
  width: 100%;
  border: none;
  background: transparent;
  text-align: left;
  padding: 8px 10px;
  font-size: 13px;
  color: #374151;
  cursor: pointer;
}
.group-suggestion-item:hover {
  background: #eff6ff;
  color: #2563eb;
}
.toggle-row { display: flex; align-items: center; justify-content: space-between; }
.toggle-row input[type=checkbox] { width: 14px; height: 14px; flex: 0 0 auto; }
.form-row { display: flex; gap: 12px; }
.identity-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.connection-options .toggle-row { border-radius: var(--radius-md); padding: 9px 11px; background: var(--surface-base); margin-bottom: 2px; }
.connection-options label { margin: 0; cursor: pointer; }
.form-scroll > .field-hint { margin-bottom: 14px; }
.flex1 { flex: 1; }
.w100 { width: 100px; }
.w80 { width: 80px; }
.tls-section { border-top: 1px solid #e5e7eb; padding-top: 12px; margin-top: 4px; }
.tls-panel { background: #f9fafb; padding: 12px; border-radius: var(--radius-sm); margin-top: 8px; border: 1px solid #e5e7eb; }
.proxy-section { border-top: 1px solid #e5e7eb; padding-top: 12px; margin-top: 4px; }
.proxy-panel { background: #f9fafb; padding: 12px; border-radius: var(--radius-sm); margin-top: 8px; border: 1px solid #e5e7eb; }
.ssh-section { border-top: 1px solid #e5e7eb; padding-top: 12px; margin-top: 4px; }
.ssh-panel { background: #f9fafb; padding: 12px; border-radius: var(--radius-sm); margin-top: 8px; border: 1px solid #e5e7eb; }
.ssh-panel label { display: block; font-size: 12px; color: #64748b; margin-bottom: 6px; }
.ssh-panel select { appearance: none; padding-right: 36px; background-color: #fff; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 12px center; cursor: pointer; }
.ssh-panel select:focus-visible { outline: 2px solid rgba(59, 130, 246, .25); outline-offset: 2px; border-color: #3b82f6; }
.theme-dark .ssh-panel select { color: #e2e8f0; background-color: #0f172a; border-color: #475569; }
.icon-color-section { border-top: 1px solid #e5e7eb; padding-top: 12px; margin-top: 4px; }
.icon-color-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  background: linear-gradient(180deg, #fbfdff 0%, #f8fafc 100%);
}
.icon-color-preview {
  display: flex;
  align-items: center;
  gap: 10px;
}
.icon-preview-badge {
  width: 34px;
  height: 34px;
  border-radius: var(--radius-md);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 14px;
  font-weight: 700;
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.2);
}
.icon-preview-text { min-width: 0; }
.icon-preview-title { font-size: 13px; font-weight: 600; color: #1f2937; }
.icon-preview-subtitle { font-size: 12px; color: #6b7280; }
.icon-color-row { display: flex; gap: 8px; align-items: center; }
.icon-color-picker {
  width: 42px;
  min-width: 42px;
  height: 34px;
  padding: 3px;
  border-radius: var(--radius-sm);
  cursor: pointer;
}
.icon-color-text { flex: 1; min-width: 0; text-transform: uppercase; }
.icon-text-row { display: flex; gap: 8px; align-items: center; }
.icon-text-input {
  flex: 1;
  min-width: 0;
  text-align: center;
  font-weight: 600;
  letter-spacing: 1px;
}
.icon-preview-badge .icon-lines {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  line-height: 1;
  white-space: nowrap;
}
.icon-preview-badge-text { font-size: 12px; line-height: 0.95; letter-spacing: -0.3px; }
.btn-color-reset { flex-shrink: 0; }
.icon-color-swatches {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.icon-swatch {
  width: 22px;
  height: 22px;
  border-radius: var(--radius-sm);
  border: 2px solid transparent;
  cursor: pointer;
  box-shadow: 0 0 0 1px rgba(148, 163, 184, 0.28);
  transition: transform var(--motion-fast), box-shadow var(--motion-fast), border-color var(--motion-fast);
}
.icon-swatch:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 10px rgba(15, 23, 42, 0.14);
}
.icon-swatch.active {
  border-color: #1f2937;
  box-shadow: 0 0 0 1px #1f2937;
}
.field-hint { margin-top: 4px; font-size: 12px; color: #9ca3af; }
.field-hint-warning {
  margin-top: 2px;
  margin-bottom: 10px;
  color: #b45309;
}
.form-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  align-items: center;
  min-height: 46px;
  padding: 6px 16px 4px;
  border-top: 1px solid #eef2f7;
  background: linear-gradient(180deg, #ffffff 0%, #fbfcfe 100%);
  flex-shrink: 0;
  box-sizing: border-box;
}
.form-messages {
  min-height: 10px;
  padding: 0 16px 4px;
  background: linear-gradient(180deg, #ffffff 0%, #fbfcfe 100%);
  flex-shrink: 0;
  box-sizing: border-box;
}
.btn-primary {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 32px;
  padding: 6px 18px;
  background: #3b82f6;
  color: white;
  border: none;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 13px;
  line-height: 1;
  font-weight: 500;
  box-sizing: border-box;
  transition: background var(--motion-base);
}
.btn-primary:hover { background: #2563eb; }
.btn-primary:disabled { background: #93c5fd; cursor: not-allowed; }
.btn-primary.disabled:hover { background: #93c5fd; }
.btn-primary.success-flash {
  background: linear-gradient(135deg, rgba(34, 197, 94, 0.96), rgba(22, 163, 74, 0.96));
  color: #f0fdf4;
  box-shadow: 0 10px 24px rgba(34, 197, 94, 0.2), 0 0 0 1px rgba(220, 252, 231, 0.22) inset;
  animation: formSaveFlashPulse 0.42s ease;
}
.btn-primary.error-flash,
.btn-secondary.error-flash {
  background: rgba(255, 241, 242, 0.98);
  color: #991b1b;
  border-color: rgba(253, 164, 175, 0.9);
  box-shadow: 0 0 0 1px rgba(254, 202, 202, 0.78) inset, 0 8px 18px rgba(239, 68, 68, 0.14);
  animation: formErrorFlashPulse 0.48s ease;
}
.btn-secondary {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 32px;
  padding: 6px 14px;
  background: #fff;
  color: #374151;
  border: 1px solid #d1d5db;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 13px;
  line-height: 1;
  font-weight: 500;
  box-sizing: border-box;
  transition: background var(--motion-fast), border-color var(--motion-fast);
}
.btn-secondary:hover { background: #f3f4f6; border-color: #9ca3af; }
.btn-secondary:disabled { opacity: 0.5; cursor: not-allowed; }
.test-msg { margin-top: 2px; padding: 6px 10px; border-radius: var(--radius-sm); font-size: 12px; }
.test-msg.ok { background: #f0fdf4; color: #166534; }
.test-msg.err { background: #fff1f2; color: #991b1b; }
.connection-form.theme-dark {
  background: rgba(15, 23, 42, 0.88);
  border-color: rgba(51, 65, 85, 0.92);
  box-shadow: 0 16px 32px rgba(2, 6, 23, 0.22);
}

.connection-form.theme-dark h3 {
  color: #e2e8f0;
  border-bottom-color: rgba(51, 65, 85, 0.92);
}

.connection-form.theme-dark .form-group label {
  color: #94a3b8;
}

.connection-form.theme-dark input[type=text],
.connection-form.theme-dark input[type=password],
.connection-form.theme-dark input[type=number],
.connection-form.theme-dark textarea,
.connection-form.theme-dark .environment-select {
  background: rgba(15, 23, 42, 0.94);
  color: #e2e8f0;
  border-color: rgba(71, 85, 105, 0.96);
}

.connection-form.theme-dark .group-suggestions {
  background: rgba(15, 23, 42, 0.98);
  border-color: rgba(71, 85, 105, 0.96);
  box-shadow: 0 12px 28px rgba(2, 6, 23, 0.42);
}

.connection-form.theme-dark .group-suggestion-item {
  color: #cbd5e1;
}

.connection-form.theme-dark .group-suggestion-item:hover {
  background: rgba(30, 64, 175, 0.24);
  color: #93c5fd;
}

.connection-form.theme-dark .tls-section,
.connection-form.theme-dark .proxy-section,
.connection-form.theme-dark .ssh-section,
.connection-form.theme-dark .icon-color-section {
  border-top-color: rgba(51, 65, 85, 0.88);
}

.connection-form.theme-dark .tls-panel,
.connection-form.theme-dark .proxy-panel,
.connection-form.theme-dark .ssh-panel,
.connection-form.theme-dark .icon-color-card {
  background: rgba(30, 41, 59, 0.72);
  border-color: rgba(51, 65, 85, 0.9);
}

.connection-form.theme-dark .icon-preview-title {
  color: #e2e8f0;
}

.connection-form.theme-dark .icon-preview-subtitle,
.connection-form.theme-dark .field-hint {
  color: #94a3b8;
}

.connection-form.theme-dark .fingerprint-hint {
  color: #94a3b8;
}

.connection-form.theme-dark .field-hint-warning {
  color: #fbbf24;
}

.connection-form.theme-dark .form-actions,
.connection-form.theme-dark .form-messages {
  border-top-color: rgba(51, 65, 85, 0.88);
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.96) 0%, rgba(15, 23, 42, 0.98) 100%);
}

.connection-form.theme-dark .btn-secondary {
  background: rgba(15, 23, 42, 0.94);
  color: #cbd5e1;
  border-color: rgba(71, 85, 105, 0.96);
}

.connection-form.theme-dark .btn-secondary:hover {
  background: rgba(30, 41, 59, 0.96);
  border-color: #60a5fa;
}

.connection-form.theme-dark .btn-primary.success-flash {
  background: linear-gradient(135deg, rgba(9, 59, 44, 0.98), rgba(13, 78, 58, 0.96));
  color: #d1fae5;
  box-shadow: 0 12px 26px rgba(5, 150, 105, 0.22), 0 0 0 1px rgba(167, 243, 208, 0.08) inset;
}

.connection-form.theme-dark .btn-primary.error-flash,
.connection-form.theme-dark .btn-secondary.error-flash {
  background: rgba(76, 20, 27, 0.96);
  color: #ffe4e6;
  border-color: rgba(251, 113, 133, 0.42);
  box-shadow: 0 0 0 1px rgba(255, 228, 230, 0.06) inset, 0 10px 22px rgba(190, 24, 93, 0.18);
}

@keyframes formSaveFlashPulse {
  0% { transform: translateY(0) scale(1); }
  48% { transform: translateY(-1px) scale(1.02); }
  100% { transform: translateY(0) scale(1); }
}

@keyframes formErrorFlashPulse {
  0% { transform: translateY(0) scale(1); }
  38% { transform: translateY(-1px) scale(1.015); }
  72% { transform: translateY(0) scale(0.995); }
  100% { transform: translateY(0) scale(1); }
}
</style>
