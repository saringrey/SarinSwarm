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
  // Animations that were held start again at an arbitrary moment; bring them back onto the beat.
  if (!resting) setTimeout(settleAll, 100)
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

const waiting = new Map<number, FrameRequestCallback>()
let handles = 0, timer = 0, frame = 0, delivered = -1
function pump(time: number): void {
  frame = 0
  // Woken a frame early: the beat has not turned over yet.
  if (beat(time) === delivered) { frame = requestAnimationFrame(pump); return }
  delivered = beat(time)
  const due = [...waiting.values()]
  waiting.clear()
  for (const callback of due) callback(time)
}
function arm(): void {
  if (frame || timer) return
  const wait = (delivered + 1) * beatMs - performance.now() - 3
  if (wait > 3) timer = window.setTimeout(() => { timer = 0; frame = requestAnimationFrame(pump) }, wait)
  else frame = requestAnimationFrame(pump)
}
/**
 * requestAnimationFrame for decoration: calls back on the frame that opens the next beat, together
 * with everything else waiting for it. The page sleeps in between instead of waking on every
 * screen frame to find it has nothing to draw.
 */
export function requestBeat(callback: FrameRequestCallback): number {
  waiting.set(++handles, callback)
  arm()
  return handles
}
export function cancelBeat(handle: number): void { waiting.delete(handle) }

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
  if (timing.easing !== easing) {
    // Eased as a whole by someone else: not ours to change.
    if (timing.easing !== 'linear' && !String(timing.easing).startsWith('steps(')) return
    effect.updateTiming({ easing })
  }
  // Its steps only share frames with everything else if it also began on a beat.
  const started = animation.startTime
  if (typeof started !== 'number' || animation.pending || animation.playState !== 'running') return
  const begins = started + (timing.delay ?? 0), late = Math.ceil(begins / beatMs - 1e-6) * beatMs - begins
  if (late > .01) animation.startTime = started + late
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
  document.addEventListener('animationstart', event => settleAll(event.target))
  // An animation's length can change after it starts (theme values, motion speed), and one paused
  // by a style rule resumes off the beat. Nothing announces either, so look again now and then.
  setInterval(() => { if (!resting) settleAll() }, 2000)
  update()
}
