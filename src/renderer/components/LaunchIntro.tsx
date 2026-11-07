import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { usePreferences, useSystemReducedMotion } from '../lib/preferences'

export const INTRO_MS = 3000
// Module evaluation is app launch; the splash wordmark times its entrance from it.
export const launchedAt = performance.now()

const NAME = 'sarinswarm'
export const GLYPHS = '01<>/\\|#%&*+=?!$@{}[]~^ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿ░▒▓'
export const randomGlyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)]

/** Moments in the boot sequence, as fractions of its length. */
const DECODE_START = .12, DECODE_END = .55, CHIME = .6

// A small synth so the boot needs no audio files: a warm swell under the sequence,
// a soft blip as each letter locks in, and a two-note chime once the name resolves.
function bootSound(duration: number) {
  let context: AudioContext
  try { context = new AudioContext() } catch { return { blip(_index: number) {}, chime() {}, close() {} } }
  const master = context.createGain()
  master.gain.value = .55
  master.connect(context.destination)
  const now = context.currentTime
  const swell = context.createOscillator(), swellGain = context.createGain(), filter = context.createBiquadFilter()
  swell.type = 'sawtooth'
  swell.frequency.value = 110
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(180, now)
  filter.frequency.exponentialRampToValueAtTime(900, now + duration * .6)
  swellGain.gain.setValueAtTime(0, now)
  swellGain.gain.linearRampToValueAtTime(.035, now + duration * .45)
  swellGain.gain.exponentialRampToValueAtTime(.0001, now + duration)
  swell.connect(filter).connect(swellGain).connect(master)
  swell.start(now)
  swell.stop(now + duration)
  const tone = (frequency: number, at: number, length: number, level: number, type: OscillatorType = 'sine') => {
    const oscillator = context.createOscillator(), gain = context.createGain()
    oscillator.type = type
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(level, at + .008)
    gain.gain.exponentialRampToValueAtTime(.0001, at + length)
    oscillator.connect(gain).connect(master)
    oscillator.start(at)
    oscillator.stop(at + length + .02)
  }
  return {
    blip(index: number) { tone(880 + index * 66, context.currentTime, .07, .03, 'square') },
    chime() {
      const at = context.currentTime
      tone(783.99, at, .9, .06)
      tone(1174.66, at + .09, 1.1, .05)
      tone(1567.98, at + .18, 1.3, .025)
    },
    close() { setTimeout(() => void context.close().catch(() => {}), 1600) }
  }
}

// Black boot screen: a cursor wakes, the name decodes out of noise one letter at a
// time while a light-green ring gathers around it, then the screen glitches away to
// reveal the launcher. It never takes pointer events, so nothing waits on it.
export default function LaunchIntro() {
  const prefs = usePreferences()
  const systemReduced = useSystemReducedMotion()
  const [playing, setPlaying] = useState(() => prefs.launchIntro && !prefs.reducedMotion && !systemReduced && prefs.animationSpeed > 0)
  const nameRef = useRef<HTMLSpanElement>(null)
  const duration = INTRO_MS * prefs.animationSpeed

  useEffect(() => {
    if (!playing) return
    const sound = prefs.launchSound ? bootSound(duration / 1000) : null
    const start = performance.now()
    let locked = 0, chimed = false, lastTick = 0, frame = 0
    const tick = (now: number) => {
      const progress = (now - start) / duration
      const node = nameRef.current
      if (node && now - lastTick > 45) {
        lastTick = now
        const decoded = Math.floor(Math.min(1, Math.max(0, (progress - DECODE_START) / (DECODE_END - DECODE_START))) * NAME.length)
        while (locked < decoded) sound?.blip(locked++)
        const visible = progress < DECODE_START * .6 ? 0 : NAME.length
        node.textContent = NAME.split('').map((letter, index) => index < decoded ? letter : index < visible ? randomGlyph() : '').join('')
        node.dataset.decoded = String(decoded === NAME.length)
      }
      if (!chimed && progress >= CHIME) { chimed = true; sound?.chime() }
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    const timer = setTimeout(() => setPlaying(false), duration + 100)
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); sound?.close() }
  }, [playing])

  if (!playing) return null
  return (
    <div data-launch-intro aria-hidden="true">
      <div data-launch-intro-grid />
      <div data-launch-intro-ring>
        {Array.from({ length: 8 }, (_, index) => (
          <span key={index} data-launch-intro-diamond style={{ '--intro-index': index } as CSSProperties} />
        ))}
      </div>
      <div data-launch-intro-title>
        <span ref={nameRef} data-launch-intro-name />
        <span data-launch-intro-cursor />
      </div>
      <span data-launch-intro-scan />
    </div>
  )
}
