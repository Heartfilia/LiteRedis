<template>
  <div class="list-editor" :class="`theme-${settingsStore.themeMode || 'light'}`">
    <FloatingMessage :message="msg" :success="ok" />
    <MemberLocation :location="location" :editing="expandShow" />
    <div v-if="pageStart" class="list-window">
      <span>{{ labels.listWindow(pageStart) }}</span>
      <button type="button" @click="workspaceStore.selectKey(keyValue.key, { refresh: true })">{{ labels.fromStart }}</button>
    </div>
    <div class="toolbar">
      <button class="btn-add" :disabled="editingIdx >= 0 || readOnly" :class="{ 'success-flash': addFlashing }" :title="t('keyEditor.addElement')" @click="showAdd = !showAdd">+</button>
      <div class="search-bar">
        <input
          v-model="searchQuery"
          class="search-input"
          :placeholder="t('keyEditor.searchElement')"
          @keydown.enter="executeSearch"
        />
        <button class="btn-search icon-search-btn" :disabled="isSearching || editingIdx >= 0" :title="t('keyTree.searchBtn')" @click="executeSearch">
          <span v-if="isSearching">…</span>
          <svg v-else viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <circle cx="11" cy="11" r="5.5" fill="none" stroke="currentColor" stroke-width="1.8" />
            <path d="M15.2 15.2 19 19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          </svg>
        </button>
        <button v-if="searchResults !== null" class="btn-clear-search icon-search-btn" :title="t('keyEditor.cancel')" @click="clearSearch">
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <path d="M6.7 6.7l10.6 10.6M17.3 6.7L6.7 17.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
          </svg>
        </button>
      </div>
      <span class="count">
        <template v-if="searchResults !== null">{{ t('keyEditor.searchResult', { current: displayItems.length, total: searchResults.length }) }}</template>
        <template v-else>{{ t('keyEditor.itemsCount', { current: sourceItems.length, total: totalItems }) }}</template>
      </span>
    </div>
    <div v-if="showAdd" class="add-row">
      <select v-model="pushDir" class="add-row-input"><option value="lpush">{{ t('keyEditor.lpush') }}</option><option value="rpush">{{ t('keyEditor.rpush') }}</option></select>
      <input v-model="newValue" class="add-row-input" placeholder="value" @keydown.enter="addItem" />
      <button class="add-row-btn add-row-btn-primary" @click="addItem">{{ t('keyEditor.add') }}</button>
      <button class="add-row-btn" @click="showAdd = false">{{ t('keyEditor.cancel') }}</button>
    </div>

    <!-- sort header -->
    <div class="list-header">
      <span v-kbd-row="{ tabindex: 0 }" class="sortable-col" @click="cycleSortOrder">
        {{ t('keyEditor.value') }} <span class="sort-icon" :class="sortOrder">{{ sortIcon }}</span>
      </span>
    </div>

    <div ref="listWrapRef" class="list-wrap">
      <div v-if="vTopPad" :style="{ height: vTopPad + 'px' }" aria-hidden="true"></div>
      <template v-for="(item, idx) in displayItems" :key="idx">
      <div v-if="idx >= vStart && idx < vEnd" class="list-item" data-vrow :class="{ 'value-hit': mark?.index === idx }">
        <span
          class="idx-badge"
          @click="openExtractMenu($event, displayOriginalIndices[idx])"
          @contextmenu.prevent="openExtractMenu($event, displayOriginalIndices[idx])"
        >
          {{ displayOriginalIndices[idx] < 0 ? '—' : displayOriginalIndices[idx] + 1 }}
        </span>
        <span
          v-if="editingIdx < 0 || editingIdx !== displayOriginalIndices[idx]"
          class="item-val"
          @dblclick="searchResults === null && sortOrder === 'none' && startEdit(displayOriginalIndices[idx], item)"
        >
          <span class="val-preview"><ValueMark v-if="mark?.index === idx" :parts="mark" /><template v-else>{{ item }}</template></span>
        </span>
        <input
          v-else
          v-model="editValue"
          :disabled="writeSaving" :readonly="readOnly"
          @keydown.enter.prevent="!$event.isComposing && saveEdit(displayOriginalIndices[idx])"
          @keydown.esc.stop="cancelEdit()"
        />
        <div class="item-actions">
          <template v-if="editingIdx < 0 || editingIdx !== displayOriginalIndices[idx]">
            <button class="btn-tiny" :class="{ copied: copiedItem === item + idx }" @click="copyItem(item, idx)">{{ copiedItem === item + idx ? '✓' : t('keyEditor.copy') }}</button>
            <button v-if="!pageStart && searchResults === null && sortOrder === 'none'" class="btn-tiny" @click="openEdit(displayOriginalIndices[idx], item, $event)">{{ t('keyEditor.edit') }}</button>
            <InlineDeleteConfirm
              v-if="displayOriginalIndices[idx] >= 0 && !readOnly"
              :label="t('keyEditor.delete')"
              :confirm-text="t('keyEditor.confirmDelete')"
              :reset-token="`${props.keyValue?.key || ''}:${displayOriginalIndices[idx]}:${item}`"
              @confirm="removeItem(item, displayOriginalIndices[idx])"
            />
          </template>
          <template v-else>
            <button class="btn-tiny btn-confirm-yes" :title="t('keyEditor.save')" :disabled="writeSaving || readOnly" @click="saveEdit(displayOriginalIndices[idx])">✅</button>
            <button class="btn-tiny btn-confirm-no" :title="t('keyEditor.cancel')" :disabled="writeSaving" @click="cancelEdit()">❌</button>
          </template>
        </div>
      </div>
      </template>
      <div v-if="vBottomPad" :style="{ height: vBottomPad + 'px' }" aria-hidden="true"></div>
    </div>

    <!-- 加载更多 -->
    <div class="load-more">
      <button
        v-if="(searchResults === null && hasMore) || (searchResults !== null && searchHasMore)"
        class="btn-load-more"
        :class="{ loading: valueLoading }"
        :title="t('keyTree.loadMore')"
        :disabled="valueLoading"
        @click="loadMore"
      >
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M4 6.2 8 10.2l4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M4 9.6 8 13.6l4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>

        </svg>
      </button>
      <span
        v-else-if="searchResults === null ? (!hasMore && totalItems > 0) : (!searchHasMore && searchResults.length > 0)"
        class="load-more-hint"
      >
        {{ t('keyEditor.itemTotal', { n: searchResults === null ? totalItems : searchResults.length }) }}
      </span>
    </div>

    <ExpandModal :show="expandShow" :title="expandTitle" :content="expandContent" :editable="expandEditable" :saving="expandSaving" :save-message="msg" :anchor="expandAnchor" @close="expandShow = false" @save="saveFromModal" />
    <ExtractMenu
      :visible="extractMenu.visible"
      :x="extractMenu.x"
      :y="extractMenu.y"
      :theme="settingsStore.themeMode || 'light'"
      :show-copy="settingsStore.debugMode"
      @open="menuOpen"
      @copy="menuCopy"
      @close="extractMenu.visible = false"
    />
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onBeforeUnmount } from 'vue'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { useConnectionsStore } from '../../stores/connections.js'
import { useSettingsStore } from '../../stores/settings.js'
import { useI18n } from '../../i18n/index.js'
import { copyToClipboard } from '../../utils/clipboard.js'
import { useRowVirtualizer } from '../../utils/virtualList.js'
import { valueSearchLabels } from '../../i18n/valueSearch.js'
import { useRowLocation } from './useValueLocation.js'
import MemberLocation from './MemberLocation.vue'
import ValueMark from './ValueMark.vue'
import { createRequestGuard } from '../../utils/requestGuard.js'
import { registerEditorGuard } from '../../utils/editSafety.js'
import { lPush, rPush, lSet, lRemoveAtChecked, searchValue, getValue } from '../../api/wails.js'
import ExpandModal from './ExpandModal.vue'
import InlineDeleteConfirm from '../common/InlineDeleteConfirm.vue'
import FloatingMessage from '../common/FloatingMessage.vue'
import ExtractMenu from '../common/ExtractMenu.vue'
import { isConnectionErrorMessage, formatConnectionLostMessage } from '../../utils/connection.js'
import { openBrowserExtract, copyExtractLink } from '../../services/browserExtract.js'
import { anchorRect } from '../../utils/anchor.js'
import './editorShared.css'

const props = defineProps({ keyValue: Object })
const workspaceStore = useWorkspaceStore()
const connectionsStore = useConnectionsStore()
// All list write paths assume a continuous prefix starting at 0. A direct
// jump is a separate read-only window until the normal first page is opened.
const pageStart = computed(() => props.keyValue?.listStart || 0)
const readOnly = computed(() => !!pageStart.value || connectionsStore.isReadOnly(workspaceStore.activeConnID))
const settingsStore = useSettingsStore()
const { t, lang } = useI18n()
const labels = computed(() => valueSearchLabels[lang.value])
const requestGuard = createRequestGuard(() => ({
  connID: workspaceStore.activeConnID,
  db: workspaceStore.currentDB,
  key: props.keyValue?.key || null,
}))

// 长列表窗口化：超过 120 行时只渲染可视区附近的行
const listWrapRef = ref(null)
const { start: vStart, end: vEnd, topPad: vTopPad, bottomPad: vBottomPad, reveal } = useRowVirtualizer({
  containerRef: listWrapRef,
  count: computed(() => displayItems.value?.length || 0),
})

const rawItems = ref([])      // 原始加载的 items（保留原始索引）
const showAdd = ref(false)
const pushDir = ref('rpush')
const newValue = ref('')
const editingIdx = ref(-1)
const writeSaving = ref(false)
const unregisterEditor = registerEditorGuard(Symbol('list'), () => ({
  dirty: editingIdx.value !== -1 || (showAdd.value && newValue.value !== ''),
  saving: writeSaving.value || expandSaving.value,
  discard: () => { editingIdx.value = -1; newValue.value = ''; showAdd.value = false },
}))
onBeforeUnmount(unregisterEditor)
const editValue = ref('')
const msg = ref('')
const ok = ref(true)
const copiedItem = ref(null)
const addFlashing = ref(false)
const totalItemCount = ref(0)
let addFlashTimer = null

function triggerAddFlash() {
  if (addFlashTimer) clearTimeout(addFlashTimer)
  addFlashing.value = true
  addFlashTimer = setTimeout(() => {
    addFlashing.value = false
    addFlashTimer = null
  }, 1100)
}

// 搜索状态（搜索结果是纯字符串数组，不含原始索引）
const searchQuery   = ref('')
const searchResults = ref(null)
const searchAppliedQuery = ref('')
const searchNextCursor = ref(0)
const searchHasMore = ref(false)
const isSearching   = ref(false)

// 排序状态
const sortOrder = ref('none')
const sortIcon = computed(() => ({ none: '⇅', asc: '↑', desc: '↓' })[sortOrder.value])
function cycleSortOrder() {
  if (editingIdx.value >= 0) return
  sortOrder.value = { none: 'desc', desc: 'asc', asc: 'none' }[sortOrder.value]
}

// expand modal
const expandShow = ref(false)
const expandTitle = ref('')
const expandContent = ref('')
const expandEditable = ref(false)
const expandSaving = ref(false)
const expandAnchor = ref(null)
const editModalIdx = ref(-1)

// 服务端分页状态
const hasMore = ref(false)
const nextOffset = ref(0)
const valueLoading = ref(false)

async function handleConnectionFailure(error, request = null) {
  if (request && !requestGuard.isCurrent(request)) return true
  if (!isConnectionErrorMessage(error)) return false
  await connectionsStore.handleConnectionFailure(request?.context.connID || workspaceStore.activeConnID, error)
  if (request && !requestGuard.isCurrent(request)) return true
  ok.value = false
  msg.value = formatConnectionLostMessage(error)
  return true
}
const totalItems = computed(() => totalItemCount.value >= 0 ? totalItemCount.value : rawItems.value.length)

// 数据源（搜索激活时不保留原始索引）
const sourceItems = computed(() =>
  searchResults.value !== null ? searchResults.value : rawItems.value
)

// 排序处理（带原始索引，仅当无搜索时保留索引）
const sortedIndexed = computed(() => {
  if (searchResults.value !== null) {
    // 搜索模式：无原始索引
    const items = [...sourceItems.value]
    if (sortOrder.value === 'asc')  items.sort((a, b) => a.localeCompare(b))
    if (sortOrder.value === 'desc') items.sort((a, b) => b.localeCompare(a))
    return items.map(item => ({ item, origIdx: -1 }))
  }
  // 非搜索模式：保留原始索引用于编辑和精确删除
  const indexed = rawItems.value.map((item, i) => ({ item, origIdx: pageStart.value + i }))
  if (sortOrder.value === 'asc')  indexed.sort((a, b) => a.item.localeCompare(b.item))
  if (sortOrder.value === 'desc') indexed.sort((a, b) => b.item.localeCompare(a.item))
  return indexed
})

// 直接显示所有已加载的数据
const displayItems = computed(() =>
  sortedIndexed.value.map(({ item }) => item)
)
const displayOriginalIndices = computed(() =>
  sortedIndexed.value.map(({ origIdx }) => origIdx)
)
const { location, mark } = useRowLocation(props, {
  items: displayItems, indices: displayOriginalIndices, container: listWrapRef, reveal, hasMore, searchResults,
})

const lastKey = ref('')
function persistSearchState(key = props.keyValue?.key || lastKey.value) {
  if (!key) return
  workspaceStore.setEditorSearchState(key, 'list', {
    query: searchQuery.value,
  })
}

watch(searchQuery, () => {
  persistSearchState()
})

onBeforeUnmount(() => {
  requestGuard.invalidateAll()
})

watch(() => props.keyValue, (kv) => {
  expandShow.value = false
  showAdd.value = false
  newValue.value = ''
  requestGuard.invalidateAll()
  persistSearchState(lastKey.value)
  valueLoading.value = false
  isSearching.value = false
  expandSaving.value = false

  rawItems.value = [...(kv?.list_val || [])]
  hasMore.value = kv?.has_more || false
  nextOffset.value = kv?.next_offset || 0
  totalItemCount.value = kv?.total_count ?? rawItems.value.length

  if (kv?.key) {
    const cached = workspaceStore.getEditorSearchState(kv.key, 'list')
    if (cached) {
      searchQuery.value = cached.query
    } else {
      searchQuery.value = ''
    }
    lastKey.value = kv.key
  } else {
    searchQuery.value = ''
    lastKey.value = ''
  }
  searchResults.value = null
  searchAppliedQuery.value = ''
  searchNextCursor.value = 0
  searchHasMore.value = false

  sortOrder.value = 'none'
  msg.value = ''
  editingIdx.value = -1
}, { immediate: true })

// —— 浏览器解析：右键行首序号，按原始索引定位提取 ——
const extractMenu = reactive({ visible: false, x: 0, y: 0, position: '' })
function openExtractMenu(e, position) {
  // 仅开发者模式且开启本地数据提取 API 时才弹出浏览器入口
  if (pageStart.value || position < 0 || !settingsStore.localApiEnabled || !settingsStore.debugMode) return
  extractMenu.x = e.clientX
  extractMenu.y = e.clientY
  extractMenu.position = position
  extractMenu.visible = true
}
async function menuOpen() {
  extractMenu.visible = false
  const opened = await openBrowserExtract({
    key: props.keyValue?.key,
    type: 'list',
    position: extractMenu.position,
    data: { list_val: [...rawItems.value], },
    totalCount: totalItemCount.value,
    hasMore: hasMore.value,
  })
  ok.value = opened
  msg.value = opened ? t('keyEditor.extractOpened') : t('keyEditor.extractFailed')
  setTimeout(() => { msg.value = '' }, 3000)
}
async function menuCopy() {
  extractMenu.visible = false
  const copied = await copyExtractLink({
    key: props.keyValue?.key,
    type: 'list',
    position: extractMenu.position,
    data: { list_val: [...rawItems.value], },
    totalCount: totalItemCount.value,
    hasMore: hasMore.value,
  })
  ok.value = copied
  msg.value = copied ? t('keyEditor.linkCopied') : t('keyEditor.extractFailed')
  setTimeout(() => { msg.value = '' }, 3000)
}

async function loadMore() {
  if (valueLoading.value || writeSaving.value || !props.keyValue?.key) return
  if (searchResults.value !== null && !searchHasMore.value) return
  if (searchResults.value === null && !hasMore.value) return
  const request = requestGuard.begin(searchResults.value !== null ? 'search' : 'load')
  valueLoading.value = true
  try {
    if (searchResults.value !== null) {
      const result = await searchValue(
        request.context.connID,
        request.context.key,
        'list',
        searchAppliedQuery.value,
        false,
        searchNextCursor.value,
      )
      if (!requestGuard.isCurrent(request)) return
      searchResults.value = [...searchResults.value, ...(result.list_val || [])]
      searchNextCursor.value = result.next_cursor || 0
      searchHasMore.value = !!result.has_more && searchNextCursor.value !== 0
      return
    }
    const result = await getValue(request.context.connID, request.context.key, 0, nextOffset.value, '', '', 'list')
    if (!requestGuard.isCurrent(request)) return
    if (result.list_val) {
      rawItems.value.push(...result.list_val)
    }
    hasMore.value = result.has_more || false
    nextOffset.value = result.next_offset || 0
  } catch (e) {
    if (!(await handleConnectionFailure(e, request)) && requestGuard.isCurrent(request)) {
      ok.value = false
      msg.value = e.message || String(e)
    }
  } finally {
    if (requestGuard.isCurrent(request)) valueLoading.value = false
    requestGuard.finish(request)
  }
}

function replaceLocalItem(idx, newVal) {
  if (idx < 0 || idx >= rawItems.value.length) return
  const nextRaw = [...rawItems.value]
  nextRaw[idx] = newVal
  rawItems.value = nextRaw
}

function addLocalItem(val, direction = pushDir.value) {
  // 已加载部分必须是连续前缀。尚有下一页时，RPUSH 的元素不在当前页末尾。
  if (direction === 'lpush') rawItems.value.unshift(val)
  else if (!hasMore.value) rawItems.value.push(val)
  nextOffset.value = rawItems.value.length
  totalItemCount.value++
}

async function executeSearch() {
  if (editingIdx.value >= 0 || writeSaving.value || valueLoading.value) return
  const pattern = searchQuery.value.trim()
  if (!pattern) { clearSearch(); return }
  const request = requestGuard.begin('search')
  isSearching.value = true
  searchResults.value = []
  searchAppliedQuery.value = ''
  searchNextCursor.value = 0
  searchHasMore.value = false
  try {
    const kv = await searchValue(request.context.connID, request.context.key, 'list', pattern, false)
    if (!requestGuard.isCurrent(request)) return
    searchResults.value = kv.list_val || []
    searchAppliedQuery.value = pattern
    searchNextCursor.value = kv.next_cursor || 0
    searchHasMore.value = !!kv.has_more && searchNextCursor.value !== 0
    editingIdx.value = -1
  } catch(e) {
    if (!(await handleConnectionFailure(e, request)) && requestGuard.isCurrent(request)) {
      ok.value = false
      msg.value = e.message
    }
  }
  finally {
    if (requestGuard.isCurrent(request)) isSearching.value = false
    requestGuard.finish(request)
  }
}

function clearSearch() {
  requestGuard.invalidate('search')
  isSearching.value = false
  if (searchResults.value !== null) valueLoading.value = false
  searchQuery.value = ''
  searchResults.value = null
  searchAppliedQuery.value = ''
  searchNextCursor.value = 0
  searchHasMore.value = false
  if (props.keyValue?.key) {
  workspaceStore.setEditorSearchState(props.keyValue.key, 'list', null)
  }
}

function startEdit(idx, val) {
  if (idx === -1 || editingIdx.value >= 0 || writeSaving.value || readOnly.value) return
  editingIdx.value = idx
  editValue.value = val
}
function cancelEdit() { if (!writeSaving.value) editingIdx.value = -1 }

function openEdit(idx, val, event) {
  if (idx === -1 || editingIdx.value >= 0 || writeSaving.value) return
  expandAnchor.value = anchorRect(event)
  expandTitle.value = `item[${idx + 1}]`
  expandContent.value = val
  editModalIdx.value = idx
  expandEditable.value = true
  expandShow.value = true
}

async function saveFromModal(newVal) {
  const idx = editModalIdx.value
  if (idx === -1 || readOnly.value || expandSaving.value) return
  const request = requestGuard.begin(`write:modal:${idx}`)
  expandSaving.value = true
  try {
    const result = await lSet(request.context.connID, request.context.key, idx, newVal)
    if (!requestGuard.isCurrent(request)) return
    if (!result.success && await handleConnectionFailure(result.message, request)) return
    ok.value = result.success
    msg.value = result.success ? t('keyEditor.updated') : (result.message || t('keyEditor.saveFailed'))
    if (result.success) {
      replaceLocalItem(idx, newVal)
      expandShow.value = false
    }
  } catch (e) {
    if (!(await handleConnectionFailure(e, request)) && requestGuard.isCurrent(request)) {
      ok.value = false
      msg.value = e.message
    }
  } finally {
    if (requestGuard.isCurrent(request)) expandSaving.value = false
    requestGuard.finish(request)
  }
}

async function copyItem(item, idx) {
  await copyToClipboard(item)
  copiedItem.value = item + idx
  setTimeout(() => { copiedItem.value = null }, 1200)
}

async function saveEdit(idx) {
  if (editingIdx.value !== idx || idx === -1 || writeSaving.value || readOnly.value) return
  const nextValue = editValue.value
  const request = requestGuard.begin(`write:item:${idx}`)
  writeSaving.value = true
  try {
    const result = await lSet(request.context.connID, request.context.key, idx, nextValue)
    if (!requestGuard.isCurrent(request)) return
    if (!result.success && await handleConnectionFailure(result.message, request)) return
    ok.value = result.success; msg.value = result.success ? t('keyEditor.updated') : (result.message || t('keyEditor.saveFailed'))
    if (result.success) { replaceLocalItem(idx, nextValue); editingIdx.value = -1 }
  } catch(e) {
    if (!(await handleConnectionFailure(e, request)) && requestGuard.isCurrent(request)) {
      ok.value = false
      msg.value = e.message
    }
  } finally {
    writeSaving.value = false
    requestGuard.finish(request)
  }
}

async function removeItem(val, origIdx) {
  if (searchResults.value !== null || !Number.isInteger(origIdx) || origIdx < 0 || rawItems.value[origIdx] !== val) return
  if (writeSaving.value || expandSaving.value || valueLoading.value || editingIdx.value >= 0 || readOnly.value) return
  const request = requestGuard.begin(`write:remove:${origIdx}`)
  writeSaving.value = true
  try {
    const { connID, db, key } = request.context
    const result = await lRemoveAtChecked(connID, db, key, origIdx, val)
    if (!requestGuard.isCurrent(request)) return
    if (!result.success && await handleConnectionFailure(result.message, request)) return
    ok.value = result.success
    if (result.success) {
      rawItems.value.splice(origIdx, 1)
      nextOffset.value = rawItems.value.length
      totalItemCount.value = Math.max(0, totalItemCount.value - 1)
      msg.value = t('keyEditor.deleted')
    } else if (result.code === 'conflict') {
      msg.value = lang.value === 'en'
        ? 'The list changed. Nothing was deleted. Refresh and check the row again.'
        : '列表已变化，未删除任何元素。请刷新后重新确认。'
    } else {
      msg.value = result.message || t('keyEditor.saveFailed')
    }
  } catch(e) {
    if (!(await handleConnectionFailure(e, request)) && requestGuard.isCurrent(request)) {
      ok.value = false
      msg.value = e.message
    }
  } finally {
    writeSaving.value = false
    requestGuard.finish(request)
  }
}

async function addItem() {
  if (!newValue.value.trim() || writeSaving.value || valueLoading.value || editingIdx.value >= 0 || readOnly.value) return
  writeSaving.value = true
  const value = newValue.value
  const direction = pushDir.value
  const request = requestGuard.begin('write:add')
  try {
    const fn = direction === 'lpush' ? lPush : rPush
    const result = await fn(request.context.connID, request.context.key, value)
    if (!requestGuard.isCurrent(request)) return
    if (!result.success && await handleConnectionFailure(result.message, request)) return
    ok.value = result.success; msg.value = result.success ? t('keyEditor.added') : (result.message || t('keyEditor.saveFailed'))
    if (result.success) {
      addLocalItem(value, direction)
      newValue.value = ''
      showAdd.value = false
      triggerAddFlash()
    }
  } catch(e) {
    if (!(await handleConnectionFailure(e, request)) && requestGuard.isCurrent(request)) {
      ok.value = false
      msg.value = e.message
    }
  } finally {
    writeSaving.value = false
    requestGuard.finish(request)
  }
}
</script>

<style scoped>
.list-editor { position: relative; display: flex; flex-direction: column; height: 100%; gap: 8px; }
.btn-add.success-flash {
  background: rgba(220, 252, 231, 0.96);
  color: #166534;
  border-color: rgba(110, 231, 183, 0.92);
  box-shadow: 0 0 0 1px rgba(187, 247, 208, 0.7) inset, 0 8px 18px rgba(34, 197, 94, 0.14);
  animation: addSuccessPulse 0.42s ease;
}
.list-header {
  display: flex; align-items: center; padding: 7px 8px;
  background: linear-gradient(180deg, rgba(248, 250, 252, 0.98), rgba(241, 245, 249, 0.96));
  border-bottom: 1px solid rgba(226, 232, 240, 0.96);
  font-size: 10.5px; font-weight: 700; color: #64748b;
  text-transform: uppercase; letter-spacing: 0.08em; flex-shrink: 0;
}
.list-wrap { flex: 1; overflow-y: auto; }
.list-window { display: flex; align-items: center; gap: 8px; color: var(--ui-secondary); font-size: var(--ui-font-caption); }
.list-window button { color: var(--ui-accent); background: transparent; border: 0; font: inherit; cursor: pointer; }
.list-item { display: flex; align-items: center; gap: 6px; padding: 6px 6px; border-bottom: 1px solid rgba(241, 245, 249, 0.96); font-size: 12px; }
.list-item:hover { background: rgba(248, 250, 252, 0.9); }
.idx-badge { background: rgba(239, 246, 255, 0.96); color: #1d4ed8; padding: 1px 6px; border-radius: var(--radius-xs); font-size: 10px; flex-shrink: 0; min-width: 28px; text-align: center; font-weight: 600; }
.list-header,
.toolbar,
.search-bar,
.btn-add,
.btn-search,
.btn-clear-search,
.count,
.add-row button,
.idx-badge,
.item-actions {
  user-select: none;
  -webkit-user-select: none;
}
.item-val {
  flex: 1;
  min-width: 0;
  font-family: monospace;
  display: block;
  cursor: pointer;
}
.val-preview {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #374151;
  font-size: 12px;
}
.list-item input { flex: 1; height: 28px; padding: 0 8px; border: 1px solid rgba(96, 165, 250, 0.92); border-radius: var(--radius-sm); font-size: 12px; outline: none; color: #1e293b; background: rgba(255, 255, 255, 0.96); box-shadow: 0 0 0 3px rgba(191, 219, 254, 0.3); }
.item-actions { display: flex; gap: 5px; flex-shrink: 0; }
.sortable-col { cursor: pointer; user-select: none; }
.sortable-col:hover { color: #374151; }
.sort-icon { display: inline-block; margin-left: 4px; font-size: 10px; color: #cbd5e1; }
.sort-icon.asc, .sort-icon.desc { color: #3b82f6; font-weight: bold; }
.load-more {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: var(--editor-footer-height);
  padding: 4px 12px;
  margin: -8px -12px 0;
  border-top: 1px solid rgba(226, 232, 240, 0.95);
  background: linear-gradient(180deg, rgba(248, 250, 252, 0.95), rgba(241, 245, 249, 0.95));
  flex-shrink: 0;
  box-sizing: border-box;
}
.load-more-hint {
  font-size: 11px;
  color: #9ca3af;
  line-height: 1;
}
.btn-tiny.copied {
  background: rgba(191, 219, 254, 0.96);
  color: #1d4ed8;
  border-color: rgba(96, 165, 250, 0.92);
  animation: copyPulse 0.26s ease;
}

.btn-confirm-yes {
  color: #16a34a;
  border-color: rgba(34, 197, 94, 0.82);
  background: rgba(240, 253, 244, 0.96);
}

.btn-confirm-yes:hover {
  background: #16a34a;
  color: #fff;
}

.btn-confirm-no {
  color: #dc2626;
  border-color: rgba(248, 113, 113, 0.82);
  background: rgba(254, 242, 242, 0.96);
}

.btn-confirm-no:hover {
  background: #dc2626;
  color: #fff;
}
.list-editor.theme-dark {
  color: #e2e8f0;
}
.list-editor.theme-dark .search-input,
.list-editor.theme-dark .add-row-input,
.list-editor.theme-dark .list-item input {
  background: rgba(15, 23, 42, 0.94);
  color: #e2e8f0;
  border-color: rgba(71, 85, 105, 0.96);
}
.list-editor.theme-dark .count,
.list-editor.theme-dark .load-more-hint {
  color: #94a3b8;
}
.list-editor.theme-dark .add-row,
.list-editor.theme-dark .list-header {
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.92), rgba(15, 23, 42, 0.88));
  border-color: rgba(51, 65, 85, 0.92);
  color: #94a3b8;
  box-shadow: inset 0 1px 0 rgba(71, 85, 105, 0.24);
}
.list-editor.theme-dark .list-item {
  border-bottom-color: rgba(30, 41, 59, 0.92);
}
.list-editor.theme-dark .list-item:hover {
  background: rgba(30, 41, 59, 0.66);
}
.list-editor.theme-dark .idx-badge {
  background: rgba(30, 64, 175, 0.22);
  color: #93c5fd;
}
.list-editor.theme-dark .val-preview {
  color: #cbd5e1;
}
.list-editor.theme-dark .sortable-col:hover {
  color: #e2e8f0;
}
.list-editor.theme-dark .load-more {
  border-top-color: rgba(51, 65, 85, 0.94);
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.96), rgba(15, 23, 42, 0.98));
}



.list-editor.theme-dark .btn-tiny {
  background: rgba(15, 23, 42, 0.94);
  color: #cbd5e1;
  border-color: rgba(71, 85, 105, 0.96);
}
.list-editor.theme-dark .btn-tiny.copied {
  background: rgba(30, 64, 175, 0.34);
  color: #dbeafe;
  border-color: rgba(147, 197, 253, 0.72);
  box-shadow: 0 0 14px rgba(59, 130, 246, 0.2);
}

.list-editor.theme-dark .btn-tiny:hover {
  background: rgba(30, 41, 59, 0.96);
  color: #e2e8f0;
  border-color: rgba(96, 165, 250, 0.34);
}

.list-editor.theme-dark .btn-add.success-flash {
  background: rgba(9, 59, 44, 0.94);
  color: #d1fae5;
  border-color: rgba(52, 211, 153, 0.5);
  box-shadow: 0 0 0 1px rgba(167, 243, 208, 0.08) inset, 0 10px 22px rgba(5, 150, 105, 0.22);
}

.list-editor.theme-dark .item-actions :deep(.delete-wrap > .btn-tiny),
.list-editor.theme-dark .item-actions :deep(.delete-wrap > .btn-tiny:hover) {
  background: rgba(15, 23, 42, 0.94);
  color: #cbd5e1;
  border-color: rgba(71, 85, 105, 0.96);
}

.list-editor.theme-dark .item-actions :deep(.delete-wrap > .btn-tiny:hover) {
  background: rgba(30, 41, 59, 0.96);
  color: #f8fafc;
  border-color: rgba(96, 165, 250, 0.34);
}

@keyframes copyPulse {
  0% { transform: translateY(0) scale(1); }
  50% { transform: translateY(-1px) scale(1.012); }
  100% { transform: translateY(-1px) scale(1); }
}

@keyframes addSuccessPulse {
  0% { transform: translateY(0) scale(1); }
  48% { transform: translateY(-1px) scale(1.03); }
  100% { transform: translateY(0) scale(1); }
}

</style>
