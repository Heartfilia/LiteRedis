import { useI18n } from '../i18n/index.js'
import { confirmDiscardEdits, tabHasDraft } from '../utils/editSafety.js'
import { confirmation } from '../utils/confirm.js'
import { useConnectionsStore } from './connections.js'

const { t } = useI18n()
export const MAX_KEY_TABS = 10

// The active connection and DB own one ordered set of tabs. IDs are never
// reused, even if a preview is replaced and the same name is opened again.
export const keyTabActions = {
  _newKeyTab(key, pinned = false) {
    const tab = { id: ++this._tabSequence, key, pinned, connID: this.activeConnID, db: this.currentDB,
      value: null, expiresAt: null, loading: false, refreshing: false, error: null }
    this.keyTabs.push(tab)
    return this.keyTabs.at(-1)
  },

  _tabIdsFor(keys) {
    const names = new Set(keys)
    return this.keyTabs.filter(tab => names.has(tab.key)).map(tab => tab.id)
  },

  _setTabTTL(tab, seconds) {
    if (!tab?.value) return
    tab.value.ttl = seconds
    tab.expiresAt = seconds > 0 ? Date.now() + seconds * 1000 : null
  },

  _activateKeyTab(tab) {
    this.valueHit = null
    this._selectionSequence++
    this._invalidateRequestScope('keyValue')
    this.selectedKey = tab?.key ?? null
    this._syncActiveKeyTab(tab)
    if (tab) this.recordRecentKey(tab.key)
  },

  _syncActiveKeyTab(tab) {
    if (tab && this.activeKeyTab !== tab) return
    this._loadingKey = tab?.loading || tab?.refreshing ? tab.key : null
    this.keyValue = tab?.value ?? null
    this.keyValueError = tab?.error ?? null
    this.keyValueLoading = !!tab?.loading
    this.keyValueRefreshing = !!tab?.refreshing
  },

  pinKeyTab(id) {
    const tab = this.keyTabs.find(item => item.id === id)
    if (tab) tab.pinned = true
  },

  moveKeyTab(id, targetID, after) {
    if (id === targetID || confirmation.value) return
    const tab = this.keyTabs.find(item => item.id === id)
    const rest = this.keyTabs.filter(item => item.id !== id)
    const index = rest.findIndex(item => item.id === targetID)
    if (!tab || index === -1) return
    rest.splice(index + (after ? 1 : 0), 0, tab)
    this.keyTabs = rest
  },

  async closeKeyTabs(id, mode = 'one') {
    const index = this.keyTabs.findIndex(tab => tab.id === id)
    if (index < 0 || confirmation.value || this._requestTokens.switchDB) return false
    const closing = this.keyTabs.filter((tab, i) => mode === 'all' || (mode === 'others' && tab.id !== id) ||
      (mode === 'right' && i > index) || (mode === 'one' && tab.id === id))
    if (!closing.length) return false
    const tabIds = closing.map(tab => tab.id)
    const count = tabIds.filter(tabHasDraft).length
    const { _requestEpoch, _selectionSequence, activeConnID, currentDB } = this
    const stillCurrent = () => this._requestEpoch === _requestEpoch && this._selectionSequence === _selectionSequence &&
      this.activeConnID === activeConnID && this.currentDB === currentDB && !this._requestTokens.switchDB &&
      closing.every(tab => this.keyTabs.includes(tab))
    if (!await confirmDiscardEdits({ tabIds, stillCurrent, message: count ? t('keyTabs.discard', { count }) : undefined }) || !stillCurrent()) return false
    this._removeKeyTabs(closing.map(tab => tab.key))
    return true
  },

  _removeKeyTabs(keys) {
    const drop = new Set(keys)
    const index = this.keyTabs.findIndex(tab => tab.key === this.selectedKey)
    const right = this.keyTabs.slice(index + 1).find(tab => !drop.has(tab.key))
    for (const tab of this.keyTabs) {
      if (drop.has(tab.key)) this._invalidateRequestScope(`value:${tab.id}`)
    }
    this.keyTabs = this.keyTabs.filter(tab => !drop.has(tab.key))
    if (!drop.has(this.selectedKey)) return
    const next = right || this.keyTabs.at(-1)
    this._activateKeyTab(next)
    if (next && !next.value && !next.loading && !next.error && !this.activeConfigInvalidated) void this._readKeyTab(next)
  },

  _openKeyTab(key, pin) {
    const existing = this.keyTabs.find(tab => tab.key === key)
    if (existing) {
      if (pin) existing.pinned = true
      return existing
    }
    const preview = this.keyTabs.find(tab => !tab.pinned)
    if (preview && tabHasDraft(preview.id)) preview.pinned = true
    if (preview && !preview.pinned && !pin) {
      this._invalidateRequestScope(`value:${preview.id}`)
      this.keyTabs = this.keyTabs.filter(tab => tab.id !== preview.id)
    } else if (this.keyTabs.length >= MAX_KEY_TABS) {
      useConnectionsStore().showGlobalToast(t('keyTabs.limit', { count: MAX_KEY_TABS }), false)
      return null
    }
    return this._newKeyTab(key, pin)
  },
}
