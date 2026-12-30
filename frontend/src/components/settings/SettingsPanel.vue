<template>
  <div class="settings-panel" :class="`theme-${settingsStore.themeMode || 'light'}`">
    <div class="settings-header">
      <div v-if="showShortcuts" class="settings-subpage-nav">
        <button type="button" class="btn-subpage-back" @click="closeShortcuts">
          <span class="subpage-back-arrow" aria-hidden="true">←</span>
          <span>{{ t('settings.shortcutsBack') }}</span>
        </button>
        <span class="settings-subpage-sep" aria-hidden="true">/</span>
        <span id="settings-shortcuts-title" class="settings-subpage-title">{{ t('settings.shortcuts') }}</span>
      </div>
      <span v-else class="settings-title-trigger" @click="handleTitleClick"><UiIcon name="settings" :size="18" />{{ t('settings.title') }}</span>
      <button class="btn-close" :aria-label="t('keyEditor.close')" @click="$emit('close')">✕</button>
    </div>

    <div v-show="!showShortcuts" class="settings-body">
      <div class="section-title">{{ t('settings.keyLoadCount') }}</div>

      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.keyScanCount') }}</span>
          <span class="label-hint">{{ t('settings.keyScanHint') }}</span>
        </label>
        <div class="input-unit count-input-wrap">
          <div class="count-input-row">
            <input
              v-model="form.keyScanCount"
              type="text"
              inputmode="numeric"
              pattern="[0-9]*"
              :class="{ 'input-invalid': shouldShowCountError('keyScanCount') }"
              @keydown="blockNonNumericInput"
              @input="sanitizeCountField('keyScanCount')"
              @blur="markCountFieldBlur('keyScanCount')"
            />
            <span class="unit">{{ t('settings.unitCount') }}</span>
          </div>
          <div v-if="shouldShowCountError('keyScanCount')" class="input-error-text">{{ COUNT_ERROR_TEXT }}</div>
        </div>
      </div>

      <div class="section-title mt">{{ t('settings.valueLoadCount') }}</div>
      <div class="setting-group">

      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.hashLoadCount') }}</span>
          <span class="label-hint">{{ t('settings.hashLoadHint') }}</span>
        </label>
        <div class="input-unit count-input-wrap">
          <div class="count-input-row">
            <input
              v-model="form.hashLoadCount"
              type="text"
              inputmode="numeric"
              pattern="[0-9]*"
              :class="{ 'input-invalid': shouldShowCountError('hashLoadCount') }"
              @keydown="blockNonNumericInput"
              @input="sanitizeCountField('hashLoadCount')"
              @blur="markCountFieldBlur('hashLoadCount')"
            />
            <span class="unit">{{ t('settings.unitItem') }}</span>
          </div>
          <div v-if="shouldShowCountError('hashLoadCount')" class="input-error-text">{{ COUNT_ERROR_TEXT }}</div>
        </div>
      </div>

      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.listLoadCount') }}</span>
          <span class="label-hint">{{ t('settings.listLoadHint') }}</span>
        </label>
        <div class="input-unit count-input-wrap">
          <div class="count-input-row">
            <input
              v-model="form.listLoadCount"
              type="text"
              inputmode="numeric"
              pattern="[0-9]*"
              :class="{ 'input-invalid': shouldShowCountError('listLoadCount') }"
              @keydown="blockNonNumericInput"
              @input="sanitizeCountField('listLoadCount')"
              @blur="markCountFieldBlur('listLoadCount')"
            />
            <span class="unit">{{ t('settings.unitItem') }}</span>
          </div>
          <div v-if="shouldShowCountError('listLoadCount')" class="input-error-text">{{ COUNT_ERROR_TEXT }}</div>
        </div>
      </div>

      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.setLoadCount') }}</span>
          <span class="label-hint">{{ t('settings.setLoadHint') }}</span>
        </label>
        <div class="input-unit count-input-wrap">
          <div class="count-input-row">
            <input
              v-model="form.setLoadCount"
              type="text"
              inputmode="numeric"
              pattern="[0-9]*"
              :class="{ 'input-invalid': shouldShowCountError('setLoadCount') }"
              @keydown="blockNonNumericInput"
              @input="sanitizeCountField('setLoadCount')"
              @blur="markCountFieldBlur('setLoadCount')"
            />
            <span class="unit">{{ t('settings.unitMember') }}</span>
          </div>
          <div v-if="shouldShowCountError('setLoadCount')" class="input-error-text">{{ COUNT_ERROR_TEXT }}</div>
        </div>
      </div>

      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.zsetLoadCount') }}</span>
          <span class="label-hint">{{ t('settings.zsetLoadHint') }}</span>
        </label>
        <div class="input-unit count-input-wrap">
          <div class="count-input-row">
            <input
              v-model="form.zsetLoadCount"
              type="text"
              inputmode="numeric"
              pattern="[0-9]*"
              :class="{ 'input-invalid': shouldShowCountError('zsetLoadCount') }"
              @keydown="blockNonNumericInput"
              @input="sanitizeCountField('zsetLoadCount')"
              @blur="markCountFieldBlur('zsetLoadCount')"
            />
            <span class="unit">{{ t('settings.unitMember') }}</span>
          </div>
          <div v-if="shouldShowCountError('zsetLoadCount')" class="input-error-text">{{ COUNT_ERROR_TEXT }}</div>
        </div>
      </div>

      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.streamLoadCount') }}</span>
          <span class="label-hint">{{ t('settings.streamLoadHint') }}</span>
        </label>
        <div class="input-unit count-input-wrap">
          <div class="count-input-row">
            <input
              v-model="form.streamLoadCount"
              type="text"
              inputmode="numeric"
              pattern="[0-9]*"
              :class="{ 'input-invalid': shouldShowCountError('streamLoadCount') }"
              @keydown="blockNonNumericInput"
              @input="sanitizeCountField('streamLoadCount')"
              @blur="markCountFieldBlur('streamLoadCount')"
            />
            <span class="unit">{{ t('settings.unitItem') }}</span>
          </div>
          <div v-if="shouldShowCountError('streamLoadCount')" class="input-error-text">{{ COUNT_ERROR_TEXT }}</div>
        </div>
      </div>

      </div>
      <div class="section-title mt">{{ t('settings.other') }}</div>
      <div class="setting-group">

      <!-- 顶部连接 Tab 暂不开放，保留既有配置以便后续优化。 -->

      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.searchHistoryLimit') }}</span>
          <span class="label-hint">{{ t('settings.searchHistoryHint') }}</span>
        </label>
        <div class="input-unit">
          <input v-model.number="form.searchHistoryLimit" type="number" min="1" max="100" step="1" />
          <span class="unit">{{ t('settings.unitItem') }}</span>
        </div>
      </div>

      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.keyDisplayMode') }}</span>
          <span class="label-hint">{{ t('settings.keyDisplayModeHint') }}</span>
        </label>
        <div class="input-unit">
          <select v-model="form.keyDisplayMode" class="lang-select">
            <option value="tree">{{ t('settings.keyDisplayTree') }}</option>
            <option value="flat">{{ t('settings.keyDisplayFlat') }}</option>
          </select>
        </div>
      </div>

      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.fontSizeLevel') }}</span>
          <span class="label-hint">{{ t('settings.fontSizeLevelHint') }}</span>
        </label>
        <div class="input-unit">
          <select v-model="form.fontSizeLevel" class="lang-select">
            <option value="small">{{ t('settings.fontSizeSmall') }}</option>
            <option value="medium">{{ t('settings.fontSizeMedium') }}</option>
            <option value="large">{{ t('settings.fontSizeLarge') }}</option>
          </select>
        </div>
      </div>

      <div class="setting-item">
        <label for="ui-language">
          <span class="label-text">{{ t('settings.language') }}</span>
          <span class="label-hint">{{ t('settings.languageHint') }}</span>
        </label>
        <div class="input-unit">
          <select id="ui-language" v-model="form.language" class="lang-select">
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </div>
      </div>
      </div>
      <div class="section-title mt">{{ t('settings.proxy') }}</div>

      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.proxyEnabled') }}</span>
          <span class="label-hint">{{ t('settings.proxyEnabledHint') }}</span>
        </label>
        <input v-model="form.proxyEnabled" type="checkbox" class="check-input" />
      </div>

      <template v-if="form.proxyEnabled">
        <div class="setting-item">
          <label>
            <span class="label-text">{{ t('settings.proxyUrl') }}</span>
            <span class="label-hint">{{ t('settings.proxyUrlHint') }}</span>
          </label>
          <div class="input-unit proxy-url-wrap">
            <input
              v-model.trim="form.proxyUrl"
              type="text"
              class="proxy-url-input"
              spellcheck="false"
              placeholder="http://127.0.0.1:1081"
            />
          </div>
        </div>
      </template>

      <div class="section-title mt">{{ t('settings.watermark') }}</div>

      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.watermarkEnabled') }}</span>
          <span class="label-hint">{{ t('settings.watermarkEnabledHint') }}</span>
        </label>
        <div class="input-unit">
          <input v-model="form.watermarkEnabled" type="checkbox" class="check-input" />
        </div>
      </div>

      <template v-if="form.watermarkEnabled">
        <div class="setting-item">
          <label>
            <span class="label-text">{{ t('settings.watermarkText') }}</span>
            <span class="label-hint">{{ t('settings.watermarkTextHint') }}</span>
          </label>
          <div class="input-unit input-unit-wide">
            <input v-model="form.watermarkText" type="text" class="text-input" />
          </div>
        </div>

        <div class="setting-item">
          <label>
            <span class="label-text">{{ t('settings.watermarkSize') }}</span>
            <span class="label-hint">{{ t('settings.watermarkSizeHint') }}</span>
          </label>
          <div class="input-unit">
            <input v-model.number="form.watermarkSize" type="number" min="10" max="48" step="1" />
            <span class="unit">px</span>
          </div>
        </div>

        <div class="setting-item">
          <label>
            <span class="label-text">{{ t('settings.watermarkAngle') }}</span>
            <span class="label-hint">{{ t('settings.watermarkAngleHint') }}</span>
          </label>
          <div class="input-unit">
            <input v-model.number="form.watermarkAngle" type="number" min="-90" max="90" step="1" />
            <span class="unit">deg</span>
          </div>
        </div>

        <div class="setting-item">
          <label>
            <span class="label-text">{{ t('settings.watermarkOpacity') }}</span>
            <span class="label-hint">{{ t('settings.watermarkOpacityHint') }}</span>
          </label>
          <div class="input-unit">
            <input v-model.number="form.watermarkOpacity" type="number" min="1" max="100" step="1" />
            <span class="unit">%</span>
          </div>
        </div>

        <div class="setting-item">
          <label>
            <span class="label-text">{{ t('settings.watermarkDensity') }}</span>
            <span class="label-hint">{{ t('settings.watermarkDensityHint') }}</span>
          </label>
          <div class="input-unit">
            <input v-model.number="form.watermarkDensity" type="number" min="1" max="5" step="1" />
            <span class="unit">{{ t('settings.unitLevel') }}</span>
          </div>
        </div>
      </template>

      <div class="section-title mt">{{ t('settings.configTransfer') }}</div>
      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.exportConfig') }}</span>
          <span class="label-hint">{{ t('settings.exportConfigHint') }}</span>
        </label>
        <div class="input-unit">
          <button
            type="button"
            class="local-api-btn"
            :class="{ danger: exportConfirming }"
            @click="handleExportConfig"
          >
            {{ exportConfirming ? t('settings.exportConfigConfirm') : t('settings.exportConfigAction') }}
          </button>
        </div>
      </div>
      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('settings.importConfig') }}</span>
          <span class="label-hint">{{ t('settings.importConfigHint') }}</span>
        </label>
        <div class="input-unit">
          <button type="button" class="local-api-btn" :disabled="importing" @click="handleImportConfig">
            {{ importing ? t('settings.importing') : t('settings.importConfigAction') }}
          </button>
        </div>
      </div>

      <OperationHistory />

      <div class="section-title mt">{{ t('diagnostics.title') }}</div>
      <div class="setting-item">
        <label>
          <span class="label-text">{{ t('diagnostics.title') }}</span>
          <span class="label-hint">{{ t('diagnostics.subtitle') }}</span>
        </label>
        <div class="input-unit">
          <button type="button" class="local-api-btn" @click="openDiagnostics">
            {{ t('diagnostics.open') }}
          </button>
        </div>
      </div>

      <section class="third-party-import-section" aria-labelledby="settings-third-party-import-title">
        <div id="settings-third-party-import-title" class="section-title mt">{{ t('settings.thirdPartyImport') }}</div>
        <p class="label-hint third-party-import-hint">{{ t('settings.thirdPartyImportHint') }}</p>
        <div class="setting-item third-party-platform">
          <div class="third-party-platform-info">
            <span class="label-text third-party-platform-name">AnotherRedisDesktopManager</span>
            <span class="label-hint">{{ t('settings.thirdPartyARDMHint') }}</span>
          </div>
          <button
            type="button"
            class="local-api-btn third-party-import-btn"
            :disabled="!!thirdPartyImporting"
            @click="handleThirdPartyImport('ardm')"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
            {{ thirdPartyImporting === 'ardm' ? t('settings.importing') : t('settings.thirdPartyImportAction') }}
          </button>
        </div>
        <div class="setting-item third-party-platform">
          <div class="third-party-platform-info">
            <span class="label-text third-party-platform-name">Tiny RDM</span>
            <span class="label-hint">{{ t('settings.thirdPartyTinyRDMHint') }}</span>
          </div>
          <button
            type="button"
            class="local-api-btn third-party-import-btn"
            :disabled="!!thirdPartyImporting"
            @click="handleThirdPartyImport('tinyrdm')"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
            {{ thirdPartyImporting === 'tinyrdm' ? t('settings.importing') : t('settings.thirdPartyImportAction') }}
          </button>
        </div>
      </section>

      <section class="software-guide-section" aria-labelledby="settings-software-guide-title">
        <div id="settings-software-guide-title" class="section-title mt">{{ t('settings.softwareGuide') }}</div>
        <div class="setting-item">
          <label>
            <span class="label-text">{{ t('settings.releaseFeatures') }}</span>
            <span class="label-hint">{{ t('settings.releaseFeaturesHint') }}</span>
          </label>
          <div class="input-unit">
            <button type="button" class="local-api-btn" @click="openFeatures">
              {{ t('settings.releaseFeaturesOpen') }}
            </button>
          </div>
        </div>
        <div class="setting-item">
          <label>
            <span class="label-text">{{ t('settings.shortcutGuide') }}</span>
            <span class="label-hint">{{ t('settings.shortcutGuideEntry') }}</span>
          </label>
          <div class="input-unit">
            <button type="button" class="local-api-btn" @click="openShortcuts">
              {{ t('settings.shortcutsOpen') }}
            </button>
          </div>
        </div>
      </section>

      <template v-if="settingsStore.debugMode">
        <div class="section-title mt">{{ t('settings.developer') }}</div>
        <div class="setting-item local-api-item">
          <label>
            <span class="label-text">{{ t('settings.localApi') }}</span>
            <span class="label-hint">{{ t('settings.localApiHint') }}</span>
          </label>
          <div class="local-api-block">
            <div class="local-api-row">
              <span class="local-api-name">{{ t('settings.localApiEnabled') }}</span>
              <input v-model="form.localApiEnabled" type="checkbox" class="check-input" />
            </div>
            <div class="local-api-row" v-if="form.localApiEnabled">
              <span class="local-api-name">{{ t('settings.localApiPort') }}</span>
              <input
                v-model.number="form.localApiPort"
                class="local-api-port"
                type="number"
                min="1024"
                max="65535"
              />
            </div>
            <div class="local-api-row" v-if="form.localApiEnabled && appVersion === 'dev'">
              <span class="local-api-name">{{ t('settings.localApiDevPortHint') }}</span>
            </div>
            <div class="local-api-row" v-if="form.localApiEnabled">
              <span class="local-api-name">{{ t('settings.localApiRedisRead') }}</span>
              <input v-model="form.localApiRedisEnabled" type="checkbox" class="check-input" />
            </div>
            <div class="local-api-row" v-if="form.localApiEnabled && form.localApiRedisEnabled">
              <span class="local-api-name">{{ t('settings.localApiAuthDisabled') }}</span>
              <input v-model="form.localApiAuthDisabled" type="checkbox" class="check-input" />
            </div>
            <div class="local-api-row" v-if="form.localApiEnabled">
              <span class="local-api-name">{{ t('settings.localApiStatus') }}</span>
              <span :class="['local-api-status', localApiInfo.running ? 'running' : 'stopped']">
                {{ localApiInfo.running ? t('settings.localApiRunning') : t('settings.localApiStopped') }}
                <template v-if="localApiInfo.running">· 127.0.0.1:{{ localApiInfo.port }}</template>
                <template v-else-if="localApiInfo.error">· {{ t('settings.localApiError') }}: {{ localApiInfo.error }}</template>
              </span>
            </div>
            <div class="local-api-row" v-if="form.localApiEnabled && localApiInfo.running && form.localApiRedisEnabled">
              <span class="local-api-name">{{ t('settings.localApiDebugPage') }}</span>
              <button type="button" class="local-api-btn" @click="openApiDocs">{{ t('settings.localApiOpenDebug') }}</button>
            </div>
            <div class="local-api-row" v-if="form.localApiEnabled && localApiInfo.token && !form.localApiAuthDisabled">
              <span class="local-api-name">{{ t('settings.localApiToken') }}</span>
              <span class="local-api-token-box">
                <code class="local-api-token">{{ localApiInfo.token }}</code>
                <button type="button" class="local-api-btn" @click="copyToken">
                  {{ tokenCopied ? t('settings.localApiCopied') : t('settings.localApiCopyToken') }}
                </button>
                <button type="button" class="local-api-btn" :class="{ danger: regenConfirming }" @click="regenerateToken">
                  {{ regenConfirming ? t('settings.localApiRegenConfirmShort') : t('settings.localApiRegenerate') }}
                </button>
              </span>
            </div>
            <div class="local-api-example" v-if="form.localApiEnabled && localApiInfo.running">
              <span class="local-api-name">{{ t('settings.localApiDocs') }}</span>
              <code class="local-api-curl">curl -H "Authorization: Bearer {{ localApiInfo.token }}" "http://127.0.0.1:{{ localApiInfo.port }}/api/&lt;connID&gt;/&lt;key&gt;?selector=&lt;field&gt;"</code>
            </div>
          </div>
        </div>
      </template>
    </div>

    <div v-if="showShortcuts" class="settings-subpage-body">
      <section class="shortcuts-section" aria-labelledby="settings-shortcuts-title">
        <p class="shortcuts-hint label-hint">{{ t('settings.shortcutsHint') }}</p>
        <div v-for="group in shortcutGroups" :key="group.title" class="shortcut-group">
          <h3 class="shortcut-group-title label-text">{{ t(`settings.${group.title}`) }}</h3>
          <dl class="shortcut-list">
            <div v-for="shortcut in group.items" :key="shortcut.description" class="shortcut-row">
              <dt class="shortcut-keys">
                <template v-for="(key, index) in shortcut.keys" :key="index">
                  <span v-if="index" class="shortcut-separator" aria-hidden="true">+</span>
                  <kbd>{{ key }}</kbd>
                </template>
              </dt>
              <dd>{{ t(`settings.${shortcut.description}`) }}</dd>
            </div>
          </dl>
        </div>
      </section>
    </div>

    <WhatsNewModal
      v-if="showFeatures"
      :version="releaseKey(featureNotes?.version || appVersion)"
      :body="featureNotes?.body || t('settings.releaseFeaturesMissing')"
      :url="featureNotes?.url || ''"
      @close="showFeatures = false"
    />

    <!-- floating toast -->
    <Teleport to="body">
      <Transition name="toast">
        <div
          v-if="displayMsg"
          class="settings-toast"
          :class="[displayOk ? 'ok' : 'err', `theme-${settingsStore.themeMode || 'light'}`]"
        >{{ displayMsg }}</div>
      </Transition>
    </Teleport>

    <div class="settings-footer">
      <div class="footer-status">
        <button class="git-link" title="GitHub" @click="openGitHub">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
          </svg>
        </button>
        <button
          class="version-box"
          :disabled="updateStore.checking || updateStore.updating"
          :title="updateStore.readyToRestart ? t('settings.restartUpdate') : updateStore.hasUpdate ? t('settings.updateNow') : t('settings.checkUpdate')"
          @click="handleVersionClick"
        >
          {{ updateStore.readyToRestart ? t('settings.restartUpdate') : updateStore.updating
            ? (updateStore.restarting ? t('settings.updateRestarting') : `${t('settings.updating')} ${updateStore.percent}%`)
            : (updateStore.checking
              ? t('settings.checkingUpdate')
              : (updateStore.hasUpdate ? t('settings.updateNow') : `${t('settings.version')} ${appVersion}`)) }}
        </button>
      </div>
      <div v-if="showShortcuts" class="footer-actions">
        <button type="button" class="btn-close-modal" @click="closeShortcuts">{{ t('settings.shortcutsBack') }}</button>
      </div>
      <div v-else class="footer-actions">
        <button class="btn-cancel" @click="reset">{{ t('settings.reset') }}</button>
        <button class="btn-close-modal" @click="$emit('close')">{{ t('settings.close') }}</button>
        <button class="btn-save" :class="{ 'success-flash': saveFlashing, 'error-flash': errorFlashing }" :disabled="saving" @click="doSave">{{ saving ? t('settings.applying') : t('settings.apply') }}</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onBeforeUnmount, onMounted } from 'vue'
import { useSettingsStore } from '../../stores/settings.js'
import { useUpdateStore } from '../../stores/update.js'
import WhatsNewModal from '../common/WhatsNewModal.vue'
import OperationHistory from './OperationHistory.vue'
import UiIcon from '../common/UiIcon.vue'
import { getLocalReleaseNotes, releaseKey } from '../../utils/releaseNotes.js'
import { useI18n } from '../../i18n/index.js'
import { registerEscapeHandler } from '../../utils/shortcuts.js'
import { getAppVersion, getLocalAPIInfo, regenerateLocalAPIToken, exportConnectionsToFile, importConnectionsFromFile, previewThirdPartyImport, applyThirdPartyImport, cancelThirdPartyImport } from '../../api/wails.js'
import { useConnectionsStore } from '../../stores/connections.js'
import { refreshLocalAPIRuntime } from '../../services/browserExtract.js'
import { copyToClipboard } from '../../utils/clipboard.js'
import { createRequestGuard } from '../../utils/requestGuard.js'
import { askConfirmation } from '../../utils/confirm.js'
import { appProxyUrlOrDefault, DEFAULT_UPDATE_PROXY_URL } from '../../utils/appProxy.js'
import { BrowserOpenURL } from '../../../wailsjs/runtime/runtime.js'

const { t, lang, setLanguage } = useI18n()

const settingsStore = useSettingsStore()

const shortcutGroups = [
  { title: 'shortcutsGlobal', items: [
    { keys: ['Cmd / Ctrl', 'K'], description: 'shortcutPalette' },
    { keys: ['Cmd / Ctrl', 'R'], description: 'shortcutRefresh' },
    { keys: ['Cmd / Ctrl', 'W'], description: 'shortcutCloseKey' },
    { keys: ['Cmd / Ctrl', 'Q'], description: 'shortcutQuit' },
    { keys: ['Esc'], description: 'shortcutEscape' },
  ] },
  { title: 'shortcutsPalette', items: [
    { keys: ['↑ / ↓'], description: 'shortcutPaletteMove' },
    { keys: ['Enter'], description: 'shortcutPaletteRun' },
  ] },
  { title: 'shortcutsConsole', items: [
    { keys: ['Tab'], description: 'shortcutConsoleComplete' },
    { keys: ['Enter'], description: 'shortcutConsoleRun' },
    { keys: ['↑ / ↓'], description: 'shortcutConsoleHistory' },
  ] },
]

const form = reactive({
  keyScanCount: 200,
  hashLoadCount: 20,
  listLoadCount: 20,
  setLoadCount: 20,
  zsetLoadCount: 20,
  streamLoadCount: 20,
  searchHistoryLimit: 10,
  keyDisplayMode: 'tree',
  fontSizeLevel: 'small',
  connectionTabsEnabled: false,
  watermarkEnabled: false,
  watermarkText: '',
  watermarkSize: 16,
  watermarkAngle: -22,
  watermarkOpacity: 12,
  watermarkDensity: 3,
  language: 'zh',
  localApiEnabled: false,
  localApiRedisEnabled: false,
  localApiAuthDisabled: false,
  localApiPort: 64201,
  proxyEnabled: false,
  proxyUrl: DEFAULT_UPDATE_PROXY_URL,
})

const saving = ref(false)
// 诊断面板由 App 统一渲染，这里只发事件
function openDiagnostics() {
  window.dispatchEvent(new CustomEvent('literedis:open-diagnostics'))
}
const showFeatures = ref(false)
const featureNotes = computed(() => getLocalReleaseNotes(appVersion.value, lang.value))
function openFeatures() {
  showFeatures.value = true
  if (featureNotes.value) void settingsStore.openNotesOnce(appVersion.value)
}
const showShortcuts = ref(false)
let disposeShortcutsEscape = null

function openShortcuts() {
  showShortcuts.value = true
}

function closeShortcuts() {
  showShortcuts.value = false
}

watch(showShortcuts, (visible) => {
  if (disposeShortcutsEscape) {
    disposeShortcutsEscape()
    disposeShortcutsEscape = null
  }
  if (visible) {
    disposeShortcutsEscape = registerEscapeHandler(() => {
      showShortcuts.value = false
    })
  }
})
const exportConfirming = ref(false)
const importing = ref(false)
const thirdPartyImporting = ref('')
let exportConfirmTimer = null
const appVersion = ref('dev')
const updateStore = useUpdateStore()
const msg = ref('')
const ok = ref(true)
// 设置面板自己的提示优先，其次是更新模块的全局提示（面板关掉再打开也能看到）
const displayMsg = computed(() => msg.value || updateStore.message)
const displayOk = computed(() => (msg.value ? ok.value : updateStore.messageOk))
const saveFlashing = ref(false)
const errorFlashing = ref(false)
const titleTapCount = ref(0)
let titleTapTimer = null
let saveFlashTimer = null
let errorFlashTimer = null
const requestGuard = createRequestGuard(() => ({}))
const COUNT_ERROR_TEXT = '只允许输入1到10000'
const countFieldTouched = reactive({
  keyScanCount: false,
  hashLoadCount: false,
  listLoadCount: false,
  setLoadCount: false,
  zsetLoadCount: false,
  streamLoadCount: false,
})

onMounted(async () => {
  await settingsStore.load()
  syncFromStore()
  resetCountFieldTouched()
  try {
    appVersion.value = await getAppVersion()
  } catch {
    appVersion.value = 'dev'
  }
  await refreshLocalAPIInfo()
  updateStore.ensureListener()
  // 每次打开设置面板静默检查一次；失败不打扰用户，只有手动点版本按钮才提示异常
  updateStore.check({ silent: true })
})

onBeforeUnmount(() => {
  if (disposeShortcutsEscape) {
    disposeShortcutsEscape()
    disposeShortcutsEscape = null
  }
  if (regenTimer) clearTimeout(regenTimer)
  requestGuard.invalidateAll()
  if (titleTapTimer) clearTimeout(titleTapTimer)
  if (saveFlashTimer) clearTimeout(saveFlashTimer)
  if (errorFlashTimer) clearTimeout(errorFlashTimer)
  if (tokenCopiedTimer) clearTimeout(tokenCopiedTimer)
})

function syncFromStore() {
  form.revision = settingsStore.revision
  form.keyScanCount = normalizeCountValue(settingsStore.keyScanCount)
  form.hashLoadCount = normalizeCountValue(settingsStore.hashLoadCount)
  form.listLoadCount = normalizeCountValue(settingsStore.listLoadCount)
  form.setLoadCount = normalizeCountValue(settingsStore.setLoadCount)
  form.zsetLoadCount = normalizeCountValue(settingsStore.zsetLoadCount)
  form.streamLoadCount = normalizeCountValue(settingsStore.streamLoadCount)
  form.searchHistoryLimit = settingsStore.searchHistoryLimit
  form.keyDisplayMode = settingsStore.keyDisplayMode
  form.fontSizeLevel = settingsStore.fontSizeLevel
  form.connectionTabsEnabled = settingsStore.connectionTabsEnabled
  form.watermarkEnabled = settingsStore.watermarkEnabled
  form.watermarkText = settingsStore.watermarkText
  form.watermarkSize = settingsStore.watermarkSize
  form.watermarkAngle = settingsStore.watermarkAngle
  form.watermarkOpacity = settingsStore.watermarkOpacity
  form.watermarkDensity = settingsStore.watermarkDensity
  form.language = settingsStore.language
  form.localApiEnabled = settingsStore.localApiEnabled
  form.localApiPort = settingsStore.localApiPort
  form.localApiRedisEnabled = settingsStore.localApiRedisEnabled
  form.localApiAuthDisabled = settingsStore.localApiAuthDisabled
  form.proxyEnabled = settingsStore.proxyEnabled
  form.proxyUrl = appProxyUrlOrDefault(settingsStore.proxyUrl)
}

function reset() {
  form.keyScanCount = 200
  form.hashLoadCount = 20
  form.listLoadCount = 20
  form.setLoadCount = 20
  form.zsetLoadCount = 20
  form.streamLoadCount = 20
  form.searchHistoryLimit = 10
  form.keyDisplayMode = 'tree'
  form.fontSizeLevel = 'small'
  form.connectionTabsEnabled = false
  form.watermarkEnabled = false
  form.watermarkText = ''
  form.watermarkSize = 16
  form.watermarkAngle = -22
  form.watermarkOpacity = 12
  form.watermarkDensity = 3
  form.language = 'zh'
  form.localApiEnabled = false
  form.localApiPort = 64201
  form.proxyEnabled = false
  form.proxyUrl = DEFAULT_UPDATE_PROXY_URL
  resetCountFieldTouched()
}

const COUNT_FIELDS = [
  'keyScanCount',
  'hashLoadCount',
  'listLoadCount',
  'setLoadCount',
  'zsetLoadCount',
  'streamLoadCount',
]

function blockNonNumericInput(event) {
  const allowKeys = ['Backspace', 'Delete', 'Tab', 'Escape', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']
  if (allowKeys.includes(event.key) || event.ctrlKey || event.metaKey) {
    return
  }
  if (!/^\d$/.test(event.key)) {
    event.preventDefault()
  }
}

function normalizeCountValue(value) {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (!digits) return 1
  const numeric = Number.parseInt(digits, 10)
  if (!Number.isFinite(numeric)) return 1
  return Math.min(10000, Math.max(1, numeric))
}

function sanitizeCountField(field) {
  form[field] = String(form[field] ?? '').replace(/\D/g, '')
}

function normalizeCountField(field) {
  form[field] = normalizeCountValue(form[field])
}

function markCountFieldBlur(field) {
  countFieldTouched[field] = true
}

function resetCountFieldTouched() {
  for (const field of COUNT_FIELDS) {
    countFieldTouched[field] = false
  }
}

function isCountFieldInvalid(field) {
  const raw = String(form[field] ?? '').trim()
  if (!raw) return true
  const numeric = Number.parseInt(raw, 10)
  return !Number.isFinite(numeric) || numeric < 1 || numeric > 10000
}

function shouldShowCountError(field) {
  return !!countFieldTouched[field] && isCountFieldInvalid(field)
}

function handleTitleClick() {
  titleTapCount.value += 1
  if (titleTapTimer) clearTimeout(titleTapTimer)
  titleTapTimer = setTimeout(() => {
    titleTapCount.value = 0
    titleTapTimer = null
  }, 1200)

  if (titleTapCount.value >= 5) {
    titleTapCount.value = 0
    settingsStore.enableDebugMode()
    ok.value = true
    msg.value = t('settings.debugModeEnabled')
    setTimeout(() => { msg.value = '' }, 3000)
  }
}

function triggerSaveFlash() {
  if (saveFlashTimer) clearTimeout(saveFlashTimer)
  if (errorFlashTimer) {
    clearTimeout(errorFlashTimer)
    errorFlashTimer = null
  }
  errorFlashing.value = false
  saveFlashing.value = true
  saveFlashTimer = setTimeout(() => {
    saveFlashing.value = false
    saveFlashTimer = null
  }, 1100)
}

function triggerErrorFlash() {
  if (errorFlashTimer) clearTimeout(errorFlashTimer)
  if (saveFlashTimer) {
    clearTimeout(saveFlashTimer)
    saveFlashTimer = null
  }
  saveFlashing.value = false
  errorFlashing.value = true
  errorFlashTimer = setTimeout(() => {
    errorFlashing.value = false
    errorFlashTimer = null
  }, 1300)
}

async function doSave() {
  saving.value = true
  msg.value = ''
  try {
    for (const field of COUNT_FIELDS) {
      if (isCountFieldInvalid(field)) {
        countFieldTouched[field] = true
        ok.value = false
        msg.value = COUNT_ERROR_TEXT
        triggerErrorFlash()
        return
      }
    }
    for (const field of COUNT_FIELDS) {
      normalizeCountField(field)
    }
    if (form.proxyEnabled && !/^(https?|socks5h?):\/\/\S+$/i.test(String(form.proxyUrl || '').trim())) {
      ok.value = false
      msg.value = t('settings.proxyUrlInvalid')
      triggerErrorFlash()
      return
    }
    const result = await settingsStore.save({ ...form })
    ok.value = result.success
    msg.value = result.success ? t('settings.saveOk') : (result.message || t('settings.saveErr'))
    if (result.success || result.code === 'settings_saved_api_failed') {
      form.revision++
      setLanguage(settingsStore.language)
    }
    if (result.success) {
      triggerSaveFlash()
      await refreshLocalAPIInfo()
      refreshLocalAPIRuntime()
      setTimeout(() => { msg.value = '' }, 3000)
    } else {
      triggerErrorFlash()
    }
  } catch (e) {
    ok.value = false
    msg.value = e.message || String(e)
    triggerErrorFlash()
  } finally {
    saving.value = false
  }
}

// —— 本地数据提取 API ——
const localApiInfo = reactive({ running: false, port: 0, token: '', error: '' })
const tokenCopied = ref(false)
let tokenCopiedTimer = null

async function refreshLocalAPIInfo() {
  try {
    const info = await getLocalAPIInfo()
    localApiInfo.running = !!info.running
    localApiInfo.port = info.port || 0
    localApiInfo.token = info.token || ''
    localApiInfo.error = info.error || ''
  } catch {
    localApiInfo.running = false
  }
}

async function copyToken() {
  const result = await copyToClipboard(localApiInfo.token)
  if (!result) return
  tokenCopied.value = true
  if (tokenCopiedTimer) clearTimeout(tokenCopiedTimer)
  tokenCopiedTimer = setTimeout(() => {
    tokenCopied.value = false
    tokenCopiedTimer = null
  }, 1500)
}

// WebView 不支持原生 confirm，改成按钮二次点击确认
const regenConfirming = ref(false)
let regenTimer = null

async function regenerateToken() {
  if (!regenConfirming.value) {
    regenConfirming.value = true
    if (regenTimer) clearTimeout(regenTimer)
    regenTimer = setTimeout(() => { regenConfirming.value = false }, 4000)
    return
  }
  regenConfirming.value = false
  if (regenTimer) clearTimeout(regenTimer)
  const result = await regenerateLocalAPIToken()
  if (!result.success) {
    ok.value = false
    msg.value = result.message || t('settings.saveErr')
    triggerErrorFlash()
  }
  refreshLocalAPIRuntime()
  await refreshLocalAPIInfo()
}

async function handleVersionClick() {
  await updateStore.runPrimaryAction()
}

// 导出前二次确认：文件里是明文密码
async function handleExportConfig() {
  if (!exportConfirming.value) {
    exportConfirming.value = true
    if (exportConfirmTimer) clearTimeout(exportConfirmTimer)
    exportConfirmTimer = setTimeout(() => {
      exportConfirming.value = false
      exportConfirmTimer = null
    }, 4000)
    return
  }
  exportConfirming.value = false
  if (exportConfirmTimer) {
    clearTimeout(exportConfirmTimer)
    exportConfirmTimer = null
  }
  try {
    const path = await exportConnectionsToFile()
    if (!path) return
    ok.value = true
    msg.value = t('settings.exportConfigDone').replace('{path}', path)
  } catch (e) {
    ok.value = false
    msg.value = e?.message || String(e)
  }
}

async function handleImportConfig() {
  if (importing.value) return
  importing.value = true
  try {
    const summary = await importConnectionsFromFile()
    if (!summary) return
    if (summary.added || summary.updated || summary.ssh_added) {
      await useConnectionsStore().loadConnections()
      ok.value = true
      let text = t('settings.importConfigDone')
        .replace('{added}', summary.added || 0)
        .replace('{updated}', summary.updated || 0)
      if (summary.ssh_added) text += ' · ' + t('settings.importSSHAdded').replace('{n}', summary.ssh_added)
      if (summary.skipped) {
        text += ' · ' + t('settings.importSkipped').replace('{n}', summary.skipped)
      }
      msg.value = text
    } else if (summary.messages && summary.messages.length) {
      ok.value = false
      msg.value = summary.messages.join('；')
    }
  } catch (e) {
    ok.value = false
    msg.value = e?.message || String(e)
  } finally {
    importing.value = false
  }
}

function thirdPartyItemLine(item) {
  return t('settings.thirdPartyPreviewItem')
    .replace('{name}', item.name || '')
    .replace('{reason}', item.reason || '')
}

function thirdPartyPreviewMessage(preview) {
  const lines = [
    t('settings.thirdPartyPreviewFile').replace('{file}', preview.file_name || ''),
    t('settings.thirdPartyPreviewCounts')
      .replace('{importable}', preview.importable || 0)
      .replace('{skipped}', preview.skipped || 0),
  ]
  if (preview.renamed) {
    lines.push(t('settings.thirdPartyPreviewRenamed').replace('{n}', preview.renamed))
  }
  const skipped = preview.skipped_items || []
  if (skipped.length) {
    lines.push(t('settings.thirdPartyPreviewSkipped'))
    for (const item of skipped.slice(0, 8)) lines.push(thirdPartyItemLine(item))
    if (skipped.length > 8) {
      lines.push(t('settings.thirdPartyPreviewMore').replace('{n}', skipped.length - 8))
    }
  }
  const warnings = preview.warnings || []
  if (warnings.length) {
    lines.push(t('settings.thirdPartyPreviewWarnings'))
    for (const warning of warnings.slice(0, 6)) lines.push('· ' + warning)
    if (warnings.length > 6) {
      lines.push(t('settings.thirdPartyPreviewMore').replace('{n}', warnings.length - 6))
    }
  }
  lines.push(t('settings.thirdPartyPreviewMerge'))
  return lines.join('\n')
}

async function handleThirdPartyImport(platform) {
  if (thirdPartyImporting.value) return
  thirdPartyImporting.value = platform
  let token = ''
  try {
    const preview = await previewThirdPartyImport(platform)
    if (!preview || preview.canceled) return
    if (!preview.token) {
      ok.value = false
      const skipped = preview.skipped_items || []
      msg.value = skipped.length
        ? [t('settings.thirdPartyNothingImportable'), ...skipped.slice(0, 5).map(thirdPartyItemLine)].join('\n')
        : t('settings.thirdPartyNothingImportable')
      return
    }
    token = preview.token
    const confirmed = await askConfirmation(thirdPartyPreviewMessage(preview), false, {
      title: t('settings.thirdPartyConfirmTitle'),
      acceptLabel: t('settings.thirdPartyConfirmAccept'),
      cancelLabel: t('settings.thirdPartyConfirmCancel'),
    })
    if (!confirmed) return

    const summary = await applyThirdPartyImport(token)
    token = ''
    if (summary.added || summary.updated || summary.ssh_added) {
      await useConnectionsStore().loadConnections()
      ok.value = true
      let text = t('settings.thirdPartyImportDone').replace('{added}', summary.added || 0)
      if (summary.ssh_added) text += ' · ' + t('settings.importSSHAdded').replace('{n}', summary.ssh_added)
      if (summary.renamed) text += ' · ' + t('settings.thirdPartyRenamedToast').replace('{n}', summary.renamed)
      if (summary.skipped) text += ' · ' + t('settings.importSkipped').replace('{n}', summary.skipped)
      msg.value = text
    } else {
      ok.value = false
      msg.value = (summary.messages && summary.messages.length)
        ? summary.messages.join('；')
        : t('settings.thirdPartyNothingImportable')
    }
  } catch (e) {
    ok.value = false
    msg.value = e?.message || String(e)
  } finally {
    if (token) {
      try {
        await cancelThirdPartyImport(token)
      } catch {
        // Best effort: an unapplied preview expires on its own.
      }
    }
    thirdPartyImporting.value = ''
  }
}

function openApiDocs() {
  if (!localApiInfo.running) return
  BrowserOpenURL('http://127.0.0.1:' + localApiInfo.port + '/docs')
}

function openGitHub() {
  BrowserOpenURL('https://github.com/Heartfilia/LiteRedis')
}

</script>

<style scoped>
.settings-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--surface-base);
  color: var(--surface-text);
  overflow: hidden;
  /* 避免误触 ctrl+A 把整个设置面板文字选中（输入框单独放开） */
  user-select: none;
  -webkit-user-select: none;
}
.settings-panel input,
.settings-panel textarea,
.settings-panel select,
.settings-panel option {
  user-select: text;
  -webkit-user-select: text;
}
.settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 20px 16px;
  border-bottom: 1px solid var(--surface-border);
  flex-shrink: 0;
  font-weight: 600;
  font-size: 14px;
  color: #111827;
  background: var(--surface-raised);
}
.settings-title-trigger {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  cursor: pointer;
  user-select: none;
  letter-spacing: 0.01em;
}
.settings-subpage-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.btn-subpage-back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border: 1px solid rgba(203, 213, 225, 0.92);
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.86);
  color: #334155;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
  flex-shrink: 0;
  transition: color var(--motion-fast), border-color var(--motion-fast), background var(--motion-fast), transform var(--motion-fast);
}
.btn-subpage-back:hover {
  color: #2563eb;
  border-color: #93c5fd;
  background: #eff6ff;
}
.btn-subpage-back:focus-visible {
  outline: none;
  border-color: #3b82f6;
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.18);
}
.subpage-back-arrow {
  font-size: 13px;
  line-height: 1;
}
.settings-subpage-sep {
  color: #cbd5e1;
  font-weight: 400;
  font-size: 13px;
  flex-shrink: 0;
}
.settings-subpage-title {
  font-size: 14px;
  font-weight: 600;
  color: #111827;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.btn-close {
  background: var(--surface-chrome);
  border: 1px solid var(--surface-border);
  border-radius: var(--radius-pill);
  font-size: 14px;
  cursor: pointer;
  color: #9ca3af;
  width: 30px;
  height: 30px;
  padding: 0;
  line-height: 1.4;
  transition: color var(--motion-fast), border-color var(--motion-fast), background var(--motion-fast), transform var(--motion-fast);
}
.btn-close:hover { color: var(--surface-text); border-color: #94a3b8; background: var(--surface-inset); }

.settings-body,
.settings-subpage-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 20px;
}

.section-title {
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-secondary);
  margin-bottom: 9px;
  padding: 0 3px;
}
.section-title.mt { margin-top: 14px; }
.setting-group { border: 1px solid var(--surface-border); border-radius: 11px; margin-bottom: 10px; background: var(--surface-raised); }
.setting-group .setting-item { padding: 10px 0; margin: 0 14px; border: 0; border-radius: 0; }
.setting-group .setting-item + .setting-item { border-top: 1px solid var(--surface-divider); }
.third-party-import-hint { margin: 0 0 12px; }
.third-party-platform { flex-wrap: wrap; gap: 12px; }
.third-party-platform-info { flex: 1; min-width: 0; }
.third-party-platform-name { overflow-wrap: anywhere; }
.third-party-import-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex-shrink: 0; }
.third-party-import-btn:disabled { opacity: .65; cursor: not-allowed; }
.shortcuts-hint { margin: 0 0 12px; }
.shortcut-group {
  padding: 12px 14px 4px;
  margin-bottom: 12px;
  border: 1px solid var(--surface-border);
  border-radius: 12px;
  background: var(--surface-raised);
}
.shortcut-group:last-child { margin-bottom: 0; }
.shortcut-group-title { margin: 0 0 6px; }
.shortcut-list { margin: 0; }
.shortcut-row {
  display: grid;
  grid-template-columns: 152px minmax(0, 1fr);
  align-items: baseline;
  gap: 12px;
  padding: 9px 0;
  border-bottom: 1px solid var(--surface-divider);
}
.shortcut-row:last-child { border-bottom: none; }
.shortcut-keys { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
.shortcut-keys kbd {
  padding: 3px 6px;
  border: 1px solid #cbd5e1;
  border-bottom-width: 2px;
  border-radius: 5px;
  background: #f8fafc;
  color: #334155;
  font: 11px/1.4 ui-monospace, monospace;
  white-space: nowrap;
}
.shortcut-separator { color: #94a3b8; font-size: 11px; }
.shortcut-row dd { margin: 0; color: #475569; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
@media (max-width: 480px) {
  .shortcut-row { grid-template-columns: 1fr; gap: 6px; }
}
.settings-panel.theme-dark .shortcut-group {
  border-color: var(--surface-border);
  background: var(--surface-raised);
}
.settings-panel.theme-dark .shortcut-row { border-bottom-color: var(--surface-divider); }
.settings-panel.theme-dark .shortcut-keys kbd { background: #1e293b; color: #e2e8f0; border-color: #475569; }
.settings-panel.theme-dark .shortcut-row dd { color: #cbd5e1; }
.proxy-url-wrap { width: 320px; max-width: 58%; }
.input-unit input.proxy-url-input {
  width: 100%;
  text-align: left;
}

.setting-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border: 1px solid var(--surface-border);
  border-radius: 12px;
  background: var(--surface-raised);
  gap: 16px;
  margin-bottom: 10px;
}
.setting-item label {
  flex: 1;
  min-width: 0;
}
.label-text {
  display: block;
  font-size: 13px;
  color: #0f172a;
  font-weight: 500;
}
.label-hint {
  display: block;
  font-size: 11px;
  color: var(--surface-muted);
  margin-top: 3px;
  line-height: 1.45;
}
.input-unit {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.count-input-wrap {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.count-input-row {
  display: flex;
  align-items: center;
  gap: 4px;
}
.input-unit input {
  width: 80px;
  padding: 7px 10px;
  border: 1px solid #cbd5e1;
  border-radius: var(--radius-md);
  font-size: 13px;
  text-align: right;
  outline: none;
  background: var(--surface-chrome);
  color: var(--surface-text);
  transition: border-color var(--motion-base), box-shadow var(--motion-base), background var(--motion-base);
}
.text-input {
  width: 220px !important;
  text-align: left !important;
}
.input-unit input.input-invalid {
  border-color: rgba(239, 68, 68, 0.9);
  box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.12);
  color: #b91c1c;
}
.input-error-text {
  font-size: 11px;
  color: #dc2626;
  line-height: 1.2;
}
.input-unit-wide {
  width: 220px;
  justify-content: flex-end;
}
.check-input {
  width: 16px !important;
  height: 16px;
  accent-color: #3b82f6;
}
.local-api-item { flex-direction: column; align-items: stretch; gap: 8px; }
.local-api-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid rgba(203, 213, 225, 0.8);
  border-radius: 10px;
  background: rgba(249, 250, 251, 0.8);
}
.local-api-row { display: flex; align-items: center; gap: 10px; }
.local-api-name { font-size: 12px; color: #6b7280; min-width: 72px; }
.local-api-port {
  width: 96px;
  padding: 5px 8px;
  border: 1px solid rgba(203, 213, 225, 0.96);
  border-radius: var(--radius-md);
  font-size: 13px;
  outline: none;
}
.local-api-status { font-size: 12px; }
.local-api-status.running { color: #16a34a; }
.local-api-status.stopped { color: #94a3b8; }
.local-api-token-box { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.local-api-token {
  font-size: 11px;
  padding: 3px 6px;
  background: rgba(226, 232, 240, 0.8);
  border-radius: var(--radius-sm);
  word-break: break-all;
}
.local-api-btn {
  font-size: 11px;
  padding: 3px 8px;
  border: 1px solid rgba(203, 213, 225, 0.96);
  border-radius: var(--radius-sm);
  background: #fff;
  cursor: pointer;
  color: #374151;
}
.local-api-btn:hover { border-color: #3b82f6; color: #3b82f6; }
.local-api-example { display: flex; flex-direction: column; gap: 4px; }
.local-api-curl {
  font-size: 11px;
  padding: 6px 8px;
  background: rgba(15, 23, 42, 0.9);
  color: #cbd5e1;
  border-radius: var(--radius-md);
  word-break: break-all;
  line-height: 1.5;
}
.input-unit input:focus:not(.input-invalid),
.local-api-port:focus { border-color: #3b82f6; box-shadow: 0 0 0 2px rgba(59,130,246,.15); }
.unit {
  font-size: 12px;
  color: #6b7280;
  white-space: nowrap;
}
.input-range-hint {
  font-size: 11px;
  color: #94a3b8;
  white-space: nowrap;
}
.lang-select {
  padding: 7px 10px;
  border: 1px solid #cbd5e1;
  border-radius: var(--radius-md);
  font-size: 13px;
  outline: none;
  background: var(--surface-chrome);
  color: var(--surface-text);
  cursor: pointer;
}
.lang-select:focus { border-color: #3b82f6; box-shadow: 0 0 0 2px rgba(59,130,246,.15); }

.settings-footer {
  gap: 12px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  border-top: 1px solid var(--surface-border);
  background: var(--surface-chrome);
}
.footer-status {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
/* 左下角 GitHub 入口 */
.git-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  min-width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid rgba(203, 213, 225, 0.92);
  border-radius: var(--radius-md);
  background: rgba(255, 255, 255, 0.9);
  color: #64748b;
  cursor: pointer;
  transition: background var(--motion-fast), border-color var(--motion-fast), color var(--motion-fast);
}
.git-link svg {
  width: 14px;
  height: 14px;
  display: block;
}
.git-link:hover {
  background: #f8fafc;
  border-color: #94a3b8;
  color: #1e293b;
}
.settings-panel.theme-dark .git-link {
  background: rgba(15, 23, 42, 0.92);
  border-color: rgba(71, 85, 105, 0.96);
  color: #94a3b8;
}
.settings-panel.theme-dark .git-link:hover {
  background: rgba(30, 41, 59, 0.96);
  border-color: #60a5fa;
  color: #e2e8f0;
}
.footer-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
}
.version-box {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 11px;
  color: #64748b;
  white-space: nowrap;
  background: var(--surface-raised);
  border: 1px solid var(--surface-border);
  border-radius: var(--radius-md);
  cursor: pointer;
  padding: 6px 10px;
  transition: color var(--motion-fast), background var(--motion-fast), border-color var(--motion-fast), box-shadow var(--motion-fast);
}
.save-msg {
  flex: 1;
  font-size: 12px;
}
.save-msg.ok { color: #166534; }
.save-msg.err { color: #991b1b; }
.btn-save {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 32px;
  padding: 6px 18px;
  background: #2563eb;
  color: white;
  border: none;
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: 13px;
  line-height: 1;
  font-weight: 500;
  box-sizing: border-box;
  transition: background var(--motion-base);
}
.btn-save:hover { background: #1d4ed8; }
.btn-save:disabled { background: #93c5fd; cursor: not-allowed; }
.btn-save.success-flash {
  background: linear-gradient(135deg, rgba(34, 197, 94, 0.96), rgba(22, 163, 74, 0.96));
  color: #f0fdf4;
  box-shadow: 0 10px 24px rgba(34, 197, 94, 0.2), 0 0 0 1px rgba(220, 252, 231, 0.22) inset;
  animation: settingsSaveFlashPulse 0.42s ease;
}
.btn-save.error-flash {
  background: linear-gradient(135deg, rgba(239, 68, 68, 0.96), rgba(220, 38, 38, 0.96));
  color: #fff7f7;
  box-shadow: 0 10px 24px rgba(239, 68, 68, 0.18), 0 0 0 1px rgba(254, 202, 202, 0.18) inset;
  animation: settingsErrorFlashPulse 0.48s ease;
}
.btn-cancel {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 32px;
  padding: 6px 14px;
  background: var(--surface-raised);
  color: var(--surface-text);
  border: 1px solid var(--surface-border);
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: 13px;
  line-height: 1;
  font-weight: 500;
  box-sizing: border-box;
  transition: background var(--motion-fast), border-color var(--motion-fast);
}
.btn-cancel:hover { background: #f3f4f6; border-color: #9ca3af; }
.version-box:hover {
  color: #374151;
  background: rgba(255, 255, 255, 0.92);
  border-color: rgba(203, 213, 225, 0.98);
  box-shadow: var(--shadow-sm);
}
.version-box:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}
.btn-close-modal {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 32px;
  padding: 6px 14px;
  background: var(--surface-raised);
  color: var(--surface-text);
  border: 1px solid var(--surface-border);
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: 13px;
  line-height: 1;
  font-weight: 500;
  box-sizing: border-box;
  transition: background var(--motion-fast), border-color var(--motion-fast);
}
.btn-close-modal:hover { background: #f3f4f6; border-color: #9ca3af; }
.settings-toast {
  position: fixed;
  top: calc(var(--titlebar-height) + 18px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 9999;
  padding: 10px 14px;
  border-radius: 11px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.01em;
  box-shadow: 0 14px 32px rgba(15, 23, 42, 0.14);
  backdrop-filter: blur(14px);
  border: 1px solid transparent;
  max-width: min(520px, calc(100vw - 24px));
  word-break: break-word;
  pointer-events: none;
  transform-origin: top center;
}
.settings-toast.ok {
  background: linear-gradient(135deg, rgba(240, 253, 244, 0.98), rgba(220, 252, 231, 0.96));
  color: #166534;
  border-color: rgba(110, 231, 183, 0.92);
  box-shadow: 0 14px 28px rgba(34, 197, 94, 0.16), 0 0 0 1px rgba(255, 255, 255, 0.35) inset;
  animation: settingsToastSuccessPulse 0.42s ease-out;
}
.settings-toast.err {
  background: linear-gradient(135deg, rgba(255, 241, 242, 0.98), rgba(255, 228, 230, 0.96));
  color: #991b1b;
  border-color: rgba(253, 164, 175, 0.9);
  box-shadow: 0 14px 28px rgba(239, 68, 68, 0.12), 0 0 0 1px rgba(255, 255, 255, 0.3) inset;
}
.settings-toast.theme-dark.ok {
  background: linear-gradient(135deg, rgba(9, 59, 44, 0.94), rgba(13, 78, 58, 0.92));
  color: #d1fae5;
  border-color: rgba(52, 211, 153, 0.5);
  box-shadow: 0 16px 34px rgba(5, 150, 105, 0.22), 0 0 0 1px rgba(167, 243, 208, 0.08) inset;
}
.settings-toast.theme-dark.err {
  background: linear-gradient(135deg, rgba(76, 20, 27, 0.94), rgba(101, 26, 37, 0.92));
  color: #fee2e2;
  border-color: rgba(251, 113, 133, 0.42);
  box-shadow: 0 16px 34px rgba(190, 24, 93, 0.18), 0 0 0 1px rgba(255, 228, 230, 0.06) inset;
}
.toast-enter-active,
.toast-leave-active {
  transition: opacity var(--motion-slow) ease, transform var(--motion-slow) ease, filter var(--motion-slow) ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(-10px) scale(0.97);
  filter: blur(3px);
}

@keyframes settingsToastSuccessPulse {
  0% {
    transform: translateX(-50%) translateY(-3px) scale(0.985);
  }

  58% {
    transform: translateX(-50%) translateY(0) scale(1.018);
  }

  100% {
    transform: translateX(-50%) translateY(0) scale(1);
  }
}

@keyframes settingsSaveFlashPulse {
  0% {
    transform: translateY(0) scale(1);
  }

  48% {
    transform: translateY(-1px) scale(1.02);
  }

  100% {
    transform: translateY(0) scale(1);
  }
}

@keyframes settingsErrorFlashPulse {
  0% {
    transform: translateY(0) scale(1);
  }

  38% {
    transform: translateY(-1px) scale(1.015);
  }

  72% {
    transform: translateY(0) scale(0.995);
  }

  100% {
    transform: translateY(0) scale(1);
  }
}
.settings-panel.theme-dark {
  color-scheme: dark;
  background: var(--surface-base);
}

.settings-panel.theme-dark .settings-header {
  border-bottom-color: var(--surface-border);
  color: var(--surface-text);
  background: var(--surface-raised);
}
.settings-panel.theme-dark .btn-subpage-back {
  background: var(--surface-chrome);
  border-color: var(--surface-border);
  color: var(--surface-text);
}
.settings-panel.theme-dark .btn-subpage-back:hover {
  background: rgba(30, 41, 59, 0.96);
  border-color: #60a5fa;
  color: #eff6ff;
}
.settings-panel.theme-dark .settings-subpage-sep {
  color: #475569;
}
.settings-panel.theme-dark .settings-subpage-title {
  color: #e2e8f0;
}

.settings-panel.theme-dark .btn-close {
  background: var(--surface-chrome);
  border-color: var(--surface-border);
  color: var(--surface-muted);
}

.settings-panel.theme-dark .section-title {
  color: var(--surface-muted);
}

.settings-panel.theme-dark .setting-item {
  border-color: var(--surface-border);
  background: var(--surface-raised);
}

.settings-panel.theme-dark .local-api-block {
  border-color: rgba(51, 65, 85, 0.9);
  background: rgba(30, 41, 59, 0.72);
}
.settings-panel.theme-dark .local-api-name { color: #94a3b8; }
.settings-panel.theme-dark .local-api-port {
  border-color: rgba(51, 65, 85, 0.9);
  background: rgba(15, 23, 42, 0.94);
  color: #e2e8f0;
}
.settings-panel.theme-dark .local-api-token { background: rgba(51, 65, 85, 0.9); color: #cbd5e1; }
.settings-panel.theme-dark .local-api-btn {
  background: rgba(15, 23, 42, 0.94);
  border-color: rgba(51, 65, 85, 0.9);
  color: #cbd5e1;
}
.settings-panel.theme-dark .local-api-btn:hover { border-color: #3b82f6; color: #60a5fa; }

.settings-panel.theme-dark .label-text {
  color: #e2e8f0;
}

.settings-panel.theme-dark .label-hint,
.settings-panel.theme-dark .unit,
.settings-panel.theme-dark .input-range-hint {
  color: var(--surface-muted);
}

.settings-panel.theme-dark .input-unit input,
.settings-panel.theme-dark .lang-select,
.settings-panel.theme-dark .text-input {
  border-color: #475569;
  background: var(--surface-inset);
  color: var(--surface-text);
}
.settings-panel.theme-dark .input-unit input.input-invalid {
  border-color: rgba(248, 113, 113, 0.9);
  box-shadow: 0 0 0 2px rgba(248, 113, 113, 0.14);
  color: #fecaca;
}
.settings-panel.theme-dark .input-error-text {
  color: #fda4af;
}

.settings-panel.theme-dark .settings-footer {
  border-top-color: var(--surface-border);
  background: var(--surface-chrome);
}

.settings-panel.theme-dark .version-box {
  color: #94a3b8;
  background: rgba(15, 23, 42, 0.9);
  border-color: rgba(71, 85, 105, 0.96);
}

.settings-panel.theme-dark .version-box:hover {
  color: #e2e8f0;
  background: rgba(30, 41, 59, 0.96);
  border-color: rgba(96, 165, 250, 0.4);
  box-shadow: var(--surface-panel-shadow);
}

.settings-panel.theme-dark .btn-cancel,
.settings-panel.theme-dark .btn-close-modal {
  background: var(--surface-raised);
  color: var(--surface-text);
  border-color: var(--surface-border);
}

.settings-panel.theme-dark .btn-cancel:hover,
.settings-panel.theme-dark .btn-close-modal:hover {
  background: rgba(30, 41, 59, 0.96);
  border-color: #60a5fa;
}


.settings-panel.theme-dark .input-unit input:focus:not(.input-invalid),
.settings-panel.theme-dark .lang-select:focus {
  border-color: #60a5fa;
  box-shadow: 0 0 0 2px rgba(96, 165, 250, 0.2);
}
.settings-panel.theme-dark .btn-close:hover {
  color: var(--surface-text);
  border-color: #64748b;
  background: var(--surface-inset);
}


/* 按下时回落到原位，避免只有抬起没有按下反馈 */
.btn-close:active:not(:disabled),
.btn-subpage-back:active:not(:disabled),
.btn-save:active:not(:disabled),
.btn-cancel:active:not(:disabled),
.git-link:active:not(:disabled),
.local-api-btn:active:not(:disabled) {
  transform: translateY(0) scale(0.985);
}
</style>
