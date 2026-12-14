// Getting new versions onto phones. A home-screen app on iPhone resumes rather
// than reloads, so it can sit on an old version for days: the new service
// worker is only found on a fresh launch, and only shows after one more reload.
// So: look for a new version on start, whenever the app comes back to the
// foreground and every half hour; once one is ready, reload right away, unless
// a question is on screen, in which case wait for the next move off it.
import { registerSW } from 'virtual:pwa-register'

const studying = () => /^#\/(practice|nonstop|item|shadow\?id)/.test(location.hash)

export function startUpdates() {
  let ready = false
  const apply = () => { if (ready && !studying()) void updateSW(true) }
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() { ready = true; apply() },
    onRegisteredSW(_url, reg) {
      if (!reg) return
      const check = () => { void reg.update().catch(() => {}) }
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
      setInterval(check, 30 * 60_000)
    },
  })
  window.addEventListener('hashchange', apply)
}
