import { getPreferences, subscribePreferences } from './preferences'

/**
 * Decoration (the header shader, the drifting sidebar photo, the flowers) redraws the whole window
 * many times a second, which keeps the graphics process busy even when nothing is happening. It
 * rests while the window is hidden, and, unless the preference is turned off, while Swarm is behind
 * another app. Status lights, spinners and terminals are not decoration and never rest.
 */
const listeners = new Set<() => void>()
let resting = false

function measure(): boolean {
  return document.hidden || (getPreferences().restWhenBehind && !document.hasFocus())
}
function update(): void {
  const next = measure()
  if (next === resting) return
  resting = next
  document.documentElement.toggleAttribute('data-ambient-resting', resting)
  for (const listener of [...listeners]) listener()
}

/** True while decoration should hold still. */
export const ambientResting = (): boolean => resting

/** Calls back whenever decoration should stop or start again. */
export function onAmbientChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

let watching = false
export function watchAmbient(): void {
  if (watching) return
  watching = true
  window.addEventListener('focus', update)
  window.addEventListener('blur', update)
  document.addEventListener('visibilitychange', update)
  subscribePreferences(update)
  update()
}
