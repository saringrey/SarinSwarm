import { useSyncExternalStore } from 'react'
import { readSetting, saveSetting } from './storage'
import { getPreferences } from './preferences'
import { readAudioBands, type AudioBands } from './audio'

export type EffectPresetId = 'still' | 'veil' | 'print' | 'signal'

export interface LayerControls {
  dither: boolean
  scanlines: boolean
  grain: boolean
  caustics: boolean
  vignette: number
  contrast: number
  speed: number
  scale: number
  halftone: number
  cell: number
}

export interface EffectsState {
  preset: EffectPresetId
  intensity: number // 0..1 master intensity
  layers: LayerControls
}

export const effectPresets: Record<EffectPresetId, EffectsState> = {
  still: {
    preset: 'still',
    intensity: 0.1,
    layers: {
      dither: true,
      scanlines: false,
      grain: false,
      caustics: false,
      vignette: 0.5,
      contrast: 1.1,
      speed: 0.0,
      scale: 2.6,
      halftone: 0,
      cell: 3,
    },
  },
  veil: {
    preset: 'veil',
    intensity: 0.5,
    layers: {
      dither: true,
      scanlines: false,
      grain: true,
      caustics: true,
      vignette: 1.0,
      contrast: 1.25,
      speed: 0.16,
      scale: 2.6,
      halftone: 0,
      cell: 3,
    },
  },
  print: {
    preset: 'print',
    intensity: 0.8,
    layers: {
      dither: true,
      scanlines: false,
      grain: true,
      caustics: false,
      vignette: 1.2,
      contrast: 1.4,
      speed: 0.08,
      scale: 2.2,
      halftone: 0.7,
      cell: 4,
    },
  },
  signal: {
    preset: 'signal',
    intensity: 1.0,
    layers: {
      dither: true,
      scanlines: true,
      grain: true,
      caustics: true,
      vignette: 0.8,
      contrast: 1.5,
      speed: 0.35,
      scale: 3.0,
      halftone: 0.3,
      cell: 2,
    },
  },
}

const defaultState: EffectsState = effectPresets.veil

function normalizeEffectsState(raw: unknown): EffectsState {
  if (!raw || typeof raw !== 'object') return defaultState
  const obj = raw as Partial<EffectsState>
  const preset: EffectPresetId =
    obj.preset && obj.preset in effectPresets ? obj.preset : 'veil'
  const base = effectPresets[preset]
  const intensity =
    typeof obj.intensity === 'number' && Number.isFinite(obj.intensity)
      ? Math.max(0, Math.min(1, obj.intensity))
      : base.intensity
  const layers = { ...base.layers, ...(obj.layers || {}) }
  return { preset, intensity, layers }
}

let snapshot: EffectsState = normalizeEffectsState(readSetting('effects', defaultState))
const stateListeners = new Set<() => void>()

export function getEffectsState(): EffectsState {
  return snapshot
}

export function subscribeEffects(listener: () => void): () => void {
  stateListeners.add(listener)
  return () => {
    stateListeners.delete(listener)
  }
}

export function setEffectsState(patch: Partial<EffectsState>): void {
  const next = normalizeEffectsState({ ...snapshot, ...patch })
  snapshot = next
  saveSetting('effects', next)
  stateListeners.forEach(fn => fn())
}

export function applyEffectPreset(id: EffectPresetId): void {
  setEffectsState(effectPresets[id])
}

export function useEffects(): EffectsState {
  return useSyncExternalStore(subscribeEffects, getEffectsState)
}

// Load Governor & Shared Animation Loop
export interface EffectFrameContext {
  time: number
  deltaTime: number
  fps: number
  audio: AudioBands
  state: EffectsState
}

export interface EffectRegistration {
  id: string
  element?: HTMLElement | null
  onFrame: (ctx: EffectFrameContext) => void
  renderStatic?: () => void
}

let panelCount = 1
export function setTerminalPanelCount(count: number): void {
  panelCount = Math.max(1, Math.min(24, count))
}
export function getTerminalPanelCount(): number {
  return panelCount
}

export function calculateTargetFps(activePanels: number): number {
  if (activePanels >= 16) return 20
  if (activePanels <= 1) return 60
  const t = (activePanels - 1) / 15
  return Math.round(60 - t * 40)
}

const registrations = new Map<string, EffectRegistration>()
const visibilityMap = new Map<string, boolean>()
let loopRunning = false
let rafHandle = 0
let lastFrameTime = 0
let surfaceObserver: IntersectionObserver | null = null

function ensureObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === 'undefined') return null
  if (!surfaceObserver) {
    surfaceObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        for (const [id, reg] of registrations.entries()) {
          if (reg.element === entry.target) {
            visibilityMap.set(id, entry.isIntersecting)
            if (!entry.isIntersecting && reg.renderStatic) {
              reg.renderStatic()
            }
          }
        }
      }
    })
  }
  return surfaceObserver
}

export function isMotionReduced(): boolean {
  const osReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true
  const appReduced = getPreferences().reducedMotion === true
  return osReduced || appReduced
}

function tick(now: number): void {
  if (!loopRunning) return

  const targetFps = calculateTargetFps(panelCount)
  const minInterval = 1000 / targetFps
  const delta = now - lastFrameTime

  if (delta < minInterval) {
    rafHandle = requestAnimationFrame(tick)
    return
  }

  const dtSeconds = Math.min(delta / 1000, 0.1)
  lastFrameTime = now

  const isDocHidden = typeof document !== 'undefined' && document.hidden
  const motionReduced = isMotionReduced()
  const audioBands = readAudioBands()

  if (!isDocHidden) {
    for (const [id, reg] of registrations.entries()) {
      const isVisible = visibilityMap.get(id) ?? true
      if (!isVisible) continue

      if (motionReduced) {
        if (reg.renderStatic) reg.renderStatic()
        continue
      }

      reg.onFrame({
        time: now / 1000,
        deltaTime: dtSeconds,
        fps: delta > 0 ? 1000 / delta : targetFps,
        audio: audioBands,
        state: snapshot,
      })
    }
  }

  rafHandle = requestAnimationFrame(tick)
}

function startLoop(): void {
  if (loopRunning) return
  loopRunning = true
  lastFrameTime = performance.now()
  rafHandle = requestAnimationFrame(tick)
}

function stopLoop(): void {
  if (!loopRunning) return
  loopRunning = false
  if (rafHandle) cancelAnimationFrame(rafHandle)
}

export function registerEffect(reg: EffectRegistration): () => void {
  registrations.set(reg.id, reg)
  visibilityMap.set(reg.id, true)

  const obs = ensureObserver()
  if (obs && reg.element) {
    obs.observe(reg.element)
  }

  if (registrations.size === 1) {
    startLoop()
  }

  return () => {
    if (obs && reg.element) {
      obs.unobserve(reg.element)
    }
    registrations.delete(reg.id)
    visibilityMap.delete(reg.id)
    if (registrations.size === 0) {
      stopLoop()
    }
  }
}

// Shared WebGL2 Context Management
let sharedEffectsCanvas: HTMLCanvasElement | null = null
let sharedEffectsGL: WebGL2RenderingContext | null = null

export function getSharedEffectsGL(canvas?: HTMLCanvasElement): WebGL2RenderingContext | null {
  if (canvas) {
    if (sharedEffectsCanvas && sharedEffectsCanvas !== canvas && sharedEffectsGL) {
      sharedEffectsGL.getExtension('WEBGL_lose_context')?.loseContext()
      sharedEffectsGL = null
    }
    sharedEffectsCanvas = canvas
    if (!sharedEffectsGL) {
      sharedEffectsGL = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: false,
        powerPreference: 'low-power',
        desynchronized: true,
      })
    }
    return sharedEffectsGL
  }
  return sharedEffectsGL
}
