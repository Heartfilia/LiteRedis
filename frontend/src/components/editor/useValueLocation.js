import { computed, inject, nextTick, watch } from 'vue'
import { keyTabScope, tabHasDraft } from '../../utils/editSafety.js'
import { useWorkspaceStore } from '../../stores/workspace.js'
import { locateRow, streamHitID } from '../../utils/valueLocation.js'

export function useValueLocation(props, resolve) {
  const workspace = useWorkspaceStore()
  const tabID = inject(keyTabScope, null)
  const location = computed(() => {
    const selected = workspace.valueHit
    if (!selected || selected.tabID !== tabID || workspace.activeKeyTab?.id !== tabID ||
        workspace.activeConfigInvalidated || workspace.keyValueRefreshing) return null
    const hit = selected.row
    if (hit.key !== props.keyValue?.key) return null
    if (tabHasDraft(tabID)) return { hit, status: 'draft' }
    if (hit.type !== props.keyValue.type) return { hit, status: 'changed' }
    return { hit, ...resolve(hit) }
  })
  const mark = computed(() => location.value?.mark)
  return { location, mark }
}

export function useRowLocation(props, { items, indices, container, reveal, hasMore, searchResults }) {
  const result = useValueLocation(props, hit => {
    const mark = locateRow(hit, items.value, indices?.value)
    const filtered = searchResults && searchResults.value !== null
    if (!mark && hit.type === 'stream') {
      const id = streamHitID(hit)
      const unloaded = id && hasMore.value && !items.value.some(entry => entry.id === id)
      return { status: unloaded ? 'streamPage' : 'changed' }
    }
    if (!mark && hit.type === 'list' && !filtered) {
      const index = Number(hit.location)
      const jump = Number.isInteger(index) && index >= 0 && index < 1000 && index < props.keyValue.total_count && !indices.value.includes(index)
      return { jump, status: jump ? 'offPage' : 'changed' }
    }
    return { mark, status: mark ? 'located' : filtered ? 'filtered' : hasMore.value ? 'offPage' : 'changed' }
  })
  watch(result.mark, async (mark, _, onCleanup) => {
    if (!mark) return
    let cancelled = false
    onCleanup(() => { cancelled = true })
    await nextTick()
    if (cancelled || !container.value) return
    reveal(mark.index)
    await nextTick()
    if (cancelled) return
    const el = container.value
    const target = el?.querySelector('mark.value-mark')
    if (!target) return
    const rect = target.getBoundingClientRect()
    el.scrollTop += rect.top - el.getBoundingClientRect().top - (el.clientHeight - rect.height) / 2
    const cell = target.parentElement
    if (cell.scrollWidth > cell.clientWidth) {
      const previous = cell.scrollLeft
      cell.scrollLeft += rect.left - cell.getBoundingClientRect().left - Math.max(0, (cell.clientWidth - rect.width) / 2)
      onCleanup(() => { cell.scrollLeft = previous })
    }
  }, { immediate: true, flush: 'post' })
  return result
}
