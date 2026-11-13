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

/**
 * Decoration moves on one shared beat. Each frame any of it draws makes the compositor redraw the
 * whole window, glass blur included, and that redraw is what an idle workspace spent its time on.
 * Separate animations each running at their own 24 or 30 frames a second still add up to a redraw
 * on nearly every screen frame, so they all step on the same 30 frames instead.
 */
export const beatMs = 1000 / 30
/** The beat a frame time (as given to requestAnimationFrame) belongs to. Draw when it changes. */
export const beat = (time: number): number => Math.floor(time / beatMs)

/**
 * Puts a slow, endless CSS animation on the beat. Spinners, pulses and anything else that cycles
 * in under three seconds is left alone, and so is anything that ends. The animation keeps its
 * easing and its length; its progress just moves in beat-sized steps that land on the same frames
 * as the canvases.
 */
function settle(animation: Animation): void {
  const effect = animation.effect
  if (!(animation instanceof CSSAnimation) || !effect) return
  const timing = effect.getTiming(), length = Number(timing.duration)
  if (timing.iterations !== Infinity || !(length >= 3000)) return
  const easing = `steps(${Math.round(length / beatMs)})`
  // Already stepped for this length, or eased as a whole by someone else: nothing to do.
  if (timing.easing === easing || (timing.easing !== 'linear' && !String(timing.easing).startsWith('steps('))) return
  effect.updateTiming({ easing })
  const started = animation.startTime
  if (typeof started !== 'number' || animation.playState !== 'running') return
  const begins = started + (timing.delay ?? 0)
  animation.startTime = started + Math.ceil(begins / beatMs) * beatMs - begins
}
function settleAll(target?: EventTarget | null): void {
  for (const animation of document.getAnimations()) {
    if (target && (animation.effect as KeyframeEffect | null)?.target !== target) continue
    void animation.ready.then(settle, () => undefined)
  }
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
  // Motion speed changes an animation's length, and with it the number of steps it needs.
  subscribePreferences(() => { setTimeout(settleAll, 200) })
  document.addEventListener('animationstart', event => settleAll(event.target))
  settleAll()
  update()
}
