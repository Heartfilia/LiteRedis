import { useI18n } from '../i18n/index.js'
import { askConfirmation } from './confirm.js'
import { getCurrentInstance, inject, shallowReactive } from 'vue'

export const keyTabScope = Symbol('key-tab')
const editors = shallowReactive(new Map())
export function registerEditorGuard(id, inspect, tabId = getCurrentInstance() ? inject(keyTabScope, null) : null) {
  editors.set(id, { inspect, tabId })
  return () => editors.delete(id)
}
export function tabHasDraft(id) {
  return id != null && [...editors.values()].some(entry => entry.tabId === id && entry.inspect().dirty)
}
export function hasUnsavedEdits() {
  return [...editors.values()].some(({ inspect }) => inspect().dirty || inspect().saving)
}
export function hasSavingEdits() {
  return [...editors.values()].some(({ inspect }) => inspect().saving)
}
// A scope limits which drafts can be discarded. In-flight writes always block
// navigation, including writes tracked outside a mounted value editor.
export async function confirmDiscardEdits({ alwaysConfirm = false, message, dialog, tabIds, editorId, stillCurrent, discardOnUnmount = false } = {}) {
  const { t } = useI18n()
  const relevant = () => [...editors.entries()].filter(([id, entry]) => editorId != null
    ? id === editorId : !tabIds || entry.tabId == null || tabIds.includes(entry.tabId))
  const registered = relevant()
  const states = registered.map(([, entry]) => entry.inspect())
  if (hasSavingEdits()) {
    await askConfirmation(t('reliability.saveInProgress'), true)
    return false
  }
  const dirty = states.some((state) => state.dirty)
  if (!dirty && !alwaysConfirm) return true
  if (!await askConfirmation(message || t('reliability.discardDraft'), false, dialog)) return false
  // A different editor must never be discarded using an older confirmation.
  if (relevant().length !== registered.length || registered.some(([id, entry], i) =>
    editors.get(id) !== entry || (!states[i].dirty && entry.inspect().dirty))) return false
  // The editor may have started saving while confirmation was open.
  if (hasSavingEdits() || (stillCurrent && !stillCurrent())) return false
  // A batch may skip or fail individual keys. Only confirmed successes will
  // unmount, so leave all drafts intact until those outcomes are known.
  if (!discardOnUnmount) states.forEach((state) => { if (state.dirty) state.discard?.() })
  return true
}
export function editResultMessage(result) {
  const { t } = useI18n()
  const keys = { conflict: 'editConflict', outcome_unknown: 'outcomeUnknown', partial_possible: 'outcomeUnknown', permission_denied: 'editPermission', unsupported: 'editUnsupported', cluster_redirect: 'clusterRedirect' }
  return keys[result?.code] ? t('reliability.' + keys[result.code]) : result?.message || t('keyEditor.saveFailed')
}
