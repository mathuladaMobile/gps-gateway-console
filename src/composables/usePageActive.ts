import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from 'vue'

/** No mouse / keyboard / scroll / touch for this long = the user is away */
export const IDLE_MS = 5 * 60 * 1000

/** Paused at least this long → refresh right away on return */
const STALE_MS = 10 * 1000

const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'] as const

/**
 * Whether this page is really in use, for auto refresh:
 * its tab is the current one (kept alive), the browser tab is visible,
 * and the user did something within IDLE_MS.
 * `onResume` runs when the page comes back after a pause of STALE_MS or more.
 */
export function usePageActive(onResume?: () => void) {
  const tabActive = ref(true)
  const visible = ref(!document.hidden)
  const lastInput = ref(Date.now())
  const now = ref(Date.now())

  const idle = computed(() => now.value - lastInput.value >= IDLE_MS)
  const active = computed(() => tabActive.value && visible.value && !idle.value)

  // Throttled: pointermove fires a lot
  let lastMark = 0
  function mark() {
    const t = Date.now()
    if (t - lastMark < 1000) return
    lastMark = t
    lastInput.value = t
    now.value = t
  }
  const onVisibility = () => {
    visible.value = !document.hidden
    if (visible.value) mark()
  }

  let clock: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    for (const e of EVENTS) window.addEventListener(e, mark, { passive: true, capture: true })
    document.addEventListener('visibilitychange', onVisibility)
    // Only to notice going idle; cheap
    clock = setInterval(() => (now.value = Date.now()), 5000)
  })
  onUnmounted(() => {
    for (const e of EVENTS) window.removeEventListener(e, mark, { capture: true })
    document.removeEventListener('visibilitychange', onVisibility)
    clearInterval(clock)
  })
  onActivated(() => {
    tabActive.value = true
    mark()
  })
  onDeactivated(() => (tabActive.value = false))

  let pausedAt = 0
  watch(active, (on) => {
    if (!on) pausedAt = Date.now()
    else if (pausedAt && Date.now() - pausedAt >= STALE_MS) onResume?.()
  })

  return { active, idle }
}
