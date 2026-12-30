// 全局快捷键：Cmd/Ctrl+R 刷新、W 关闭 key、Q 确认退出；Esc 关闭浮层。
const escapeHandlers = []
let installed = false

// Esc 只交给最上层。多选等工作区操作排在所有浮层之后。
export function registerEscapeHandler(handler, { fallback = false } = {}) {
  if (typeof handler !== 'function') return () => {}
  const entry = { handler }
  if (fallback) escapeHandlers.unshift(entry)
  else escapeHandlers.push(entry)
  return () => {
    const index = escapeHandlers.indexOf(entry)
    if (index >= 0) escapeHandlers.splice(index, 1)
  }
}

function runTopEscapeHandler(event) {
  const entry = escapeHandlers[escapeHandlers.length - 1]
  if (!entry) return false
  try {
    return entry.handler(event) !== false
  } catch (e) {
    // 关闭回调出错不应该阻塞按键处理
  }
  return true
}

export function installGlobalShortcuts() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('keydown', (event) => {
    const cmdOrCtrl = event.metaKey || event.ctrlKey
    if (cmdOrCtrl && !event.shiftKey && !event.altKey && ['w', 'q'].includes(event.key.toLowerCase())) {
      event.preventDefault()
      if (!event.repeat) window.dispatchEvent(new CustomEvent(event.key.toLowerCase() === 'w' ? 'literedis:close-key' : 'literedis:quit'))
      return
    }
    if (cmdOrCtrl && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      window.dispatchEvent(new CustomEvent('literedis:command-palette'))
      return
    }
    if (cmdOrCtrl && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'r') {
      // 不拦截的话 WebView 会尝试刷新页面
      event.preventDefault()
      window.dispatchEvent(new CustomEvent('literedis:refresh-key'))
      return
    }
    if (event.key === 'Escape') {
      if (runTopEscapeHandler(event)) {
        event.preventDefault()
      }
    }
  })
}
