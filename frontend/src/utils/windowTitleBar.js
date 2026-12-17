import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Environment, WindowIsFullscreen, WindowSetDarkTheme, WindowSetLightTheme, WindowSetSystemDefaultTheme, WindowToggleMaximise } from '../../wailsjs/runtime/runtime.js'
import { setTitleBarTheme } from '../api/wails.js'

export function useWindowTitleBar(settings) {
  // Reserve space for the traffic lights even before Environment() resolves.
  const macWebView = window.webkit?.messageHandlers?.external && /^Mac/.test(navigator.platform)
  const platform = ref(macWebView ? 'darwin' : '')
  const macTitleBar = computed(() => platform.value === 'darwin')
  const contrast = window.matchMedia('(forced-colors: active)')
  const forced = ref(contrast.matches)
  const updateContrast = () => { forced.value = contrast.matches }

  watch(macTitleBar, enabled => {
    document.documentElement.classList.toggle('mac-titlebar', enabled)
  }, { immediate: true, flush: 'sync' })

  onMounted(async () => {
    contrast.addEventListener?.('change', updateContrast)
    try {
      const env = await Environment()
      if (env?.platform) platform.value = env.platform
    } catch { /* Browser preview: the system frame is not available. */ }
  })
  onBeforeUnmount(() => {
    contrast.removeEventListener?.('change', updateContrast)
    document.documentElement.classList.remove('mac-titlebar')
  })

  // Auto uses the resolved colour. Geek shares Dark's CSS, but has its own tint.
  const palette = computed(() => forced.value ? 'system' : settings.themePreference === 'geek' ? 'geek' : settings.themeMode)
  let pending = Promise.resolve()
  watch([platform, palette, () => settings.themePreference], ([os, theme, preference], _, onCleanup) => {
    if (os !== 'windows' && os !== 'linux') return
    let stale = false
    onCleanup(() => { stale = true })
    // Serialize native updates so a slow call can't undo a later selection.
    pending = pending.then(async () => {
      if (stale) return
      if (os === 'windows') {
        if (theme === 'system' || preference === 'auto') WindowSetSystemDefaultTheme()
        else if (theme === 'dark' || theme === 'geek') WindowSetDarkTheme()
        else WindowSetLightTheme()
      }
      await setTitleBarTheme(theme)
    }).catch(() => { /* Keep the native frame if the desktop rejects custom colours. */ })
  })

  async function zoomWindow() {
    if (macTitleBar.value && !await WindowIsFullscreen()) WindowToggleMaximise()
  }

  return { macTitleBar, zoomWindow }
}
