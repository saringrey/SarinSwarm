import { useSyncExternalStore } from 'react'

/**
 * A shared one-second clock. Every running pane timer and the info sidebar used to start their own
 * interval; they now read one ticker that only runs while something is listening and the window is
 * visible, and that re-renders listeners together instead of at scattered offsets.
 */
let now = Date.now()
let timer: ReturnType<typeof setInterval> | undefined
const listeners = new Set<() => void>()
const tick = () => { now = Date.now(); listeners.forEach(fn => fn()) }
function sync(): void {
  const wanted = listeners.size > 0 && (typeof document === 'undefined' || document.visibilityState !== 'hidden')
  if (wanted && !timer) { tick(); timer = setInterval(tick, 1000) }
  else if (!wanted && timer) { clearInterval(timer); timer = undefined }
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', sync)
function subscribe(listener: () => void): () => void {
  listeners.add(listener); sync()
  return () => { listeners.delete(listener); sync() }
}
const idle = () => 0
/** The current time, updated every second while `active`; 0 when inactive, so nothing re-renders. */
export function useNow(active = true): number {
  return useSyncExternalStore(active ? subscribe : noop, active ? () => now : idle, idle)
}
function noop(): () => void { return () => {} }
