#!/usr/bin/env bash
set -euo pipefail

echo "==> 1. Writing src/renderer/lib/effects.ts"
cat << 'FILE_EOF' > src/renderer/lib/effects.ts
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
FILE_EOF

echo "==> 2. Writing src/renderer/lib/audio.ts"
cat << 'FILE_EOF' > src/renderer/lib/audio.ts
export interface SpectrumFeed {
  analyser: AnalyserNode
  label: string
}

export interface AudioBands {
  low: number   // 20 - 250 Hz (0..1)
  mid: number   // 250 - 4000 Hz (0..1)
  high: number  // 4000 - 16000 Hz (0..1)
  rms: number   // Overall signal level (0..1)
  onset: number // Energy delta flux / beat transient (0..1)
}

let feed: SpectrumFeed | null = null
const listeners = new Set<() => void>()

const freqData = new Uint8Array(1024)
let cachedBands: AudioBands = { low: 0, mid: 0, high: 0, rms: 0, onset: 0 }
let previousRms = 0

export function publishSpectrum(next: SpectrumFeed | null): void {
  feed = next
  for (const listener of listeners) listener()
}

export function spectrumFeed(): SpectrumFeed | null {
  return feed
}

export function subscribeSpectrum(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function readAudioBands(analyserOverride?: AnalyserNode | null): AudioBands {
  const activeAnalyser = analyserOverride ?? feed?.analyser
  if (!activeAnalyser) {
    cachedBands = { low: 0, mid: 0, high: 0, rms: 0, onset: 0 }
    previousRms = 0
    return cachedBands
  }

  const sampleRate = activeAnalyser.context?.sampleRate || 48000
  const binCount = activeAnalyser.frequencyBinCount
  activeAnalyser.getByteFrequencyData(freqData)

  const nyquist = sampleRate / 2
  const binHz = nyquist / binCount

  const lowEndBin = Math.max(1, Math.min(binCount, Math.floor(250 / binHz)))
  const midEndBin = Math.max(lowEndBin + 1, Math.min(binCount, Math.floor(4000 / binHz)))
  const highEndBin = Math.max(midEndBin + 1, Math.min(binCount, Math.floor(16000 / binHz)))

  let lowSum = 0
  for (let i = 1; i < lowEndBin; i++) lowSum += freqData[i]
  const low = lowEndBin > 1 ? lowSum / ((lowEndBin - 1) * 255) : 0

  let midSum = 0
  for (let i = lowEndBin; i < midEndBin; i++) midSum += freqData[i]
  const mid = midSum / ((midEndBin - lowEndBin) * 255)

  let highSum = 0
  for (let i = midEndBin; i < highEndBin; i++) highSum += freqData[i]
  const high = highSum / ((highEndBin - midEndBin) * 255)

  let sumSquares = 0
  for (let i = 1; i < highEndBin; i++) {
    const norm = freqData[i] / 255
    sumSquares += norm * norm
  }
  const rms = Math.sqrt(sumSquares / Math.max(1, highEndBin - 1))

  const flux = Math.max(0, rms - previousRms)
  const onset = Math.min(1, flux * 4.0)
  previousRms = rms

  cachedBands = {
    low: Math.min(1, low),
    mid: Math.min(1, mid),
    high: Math.min(1, high),
    rms: Math.min(1, rms),
    onset,
  }
  return cachedBands
}

export function currentAudioBands(): AudioBands {
  return cachedBands
}
FILE_EOF

echo "==> 3. Writing src/renderer/components/ui/dither-field.tsx"
cat << 'FILE_EOF' > src/renderer/components/ui/dither-field.tsx
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { registerEffect, getSharedEffectsGL, useEffects } from '@/lib/effects'

export interface DitherFieldProps {
  children?: ReactNode
  className?: string
  paused?: boolean
  scale?: number
  speed?: number
  contrast?: number
  warp?: number
  vignette?: number
  rings?: number
  halftone?: number
  cell?: number
}

interface FieldSettings {
  cell: number
  contrast: number
  halftone: number
  rings: number
  scale: number
  speed: number
  vignette: number
  warp: number
}

interface FieldController {
  destroy: () => void
  render: () => void
  resize: () => void
  step: (dt: number, energy: number) => void
  setSettings: (settings: FieldSettings) => void
}

const MAX_DPR = 1
const MAX_PIXELS = 2_400_000

const DEFAULT_SCALE = 2.6
const DEFAULT_SPEED = 0.16
const DEFAULT_CONTRAST = 1.25
const DEFAULT_WARP = 0.85
const DEFAULT_VIGNETTE = 1
const DEFAULT_RINGS = 0.35
const DEFAULT_HALFTONE = 0
const DEFAULT_CELL = 3

const VERTEX_SHADER = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

out vec4 fragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uScale;
uniform float uContrast;
uniform float uWarp;
uniform float uVignette;
uniform float uRings;
uniform float uHalftone;
uniform float uCell;
uniform float uEnergy;

const mat2 OCTAVE_ROT = mat2(0.8, 0.6, -0.6, 0.8);

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int octave = 0; octave < 4; octave++) {
    sum += amp * valueNoise(p);
    p = OCTAVE_ROT * p * 2.03;
    amp *= 0.5;
  }
  return sum;
}

float ridged(vec2 p) {
  float sum = 0.0;
  float weight = 0.0;
  float amp = 0.5;
  for (int octave = 0; octave < 5; octave++) {
    float n = 1.0 - abs(valueNoise(p) * 2.0 - 1.0);
    sum += amp * n * n;
    weight += amp;
    p = OCTAVE_ROT * p * 2.07;
    amp *= 0.5;
  }
  return sum / weight;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  vec2 p = uv * uScale;

  float t = uTime;
  vec2 first = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3 - t)));
  vec2 second = vec2(
    fbm(p + uWarp * 2.4 * first + vec2(1.7, 9.2 + t)),
    fbm(p + uWarp * 2.4 * first + vec2(8.3, 2.8 - t))
  );
  vec2 warped = p + uWarp * 3.1 * second;

  float caustic = ridged(warped);
  float body = fbm(warped * 0.7 + 11.0);

  float luminance = mix(body, caustic, 0.66);

  float radius = length(uv);
  float rings = 0.5 + 0.5 * sin(radius * 26.0 - t * 0.7);
  luminance += uRings * rings * 0.10;

  float aperture = smoothstep(1.25, 0.12, radius * 1.45);
  luminance *= mix(1.0, aperture, uVignette);

  luminance = pow(clamp(luminance, 0.0, 1.0), uContrast);
  luminance = clamp(luminance * (1.0 + uEnergy * 0.55), 0.0, 1.0);

  vec3 igc = fract(vec3(52.9829189) * fract(0.06711056 * gl_FragCoord.x + 0.00583715 * gl_FragCoord.y));
  float threshold = (igc.r + igc.g + igc.b) / 3.0;

  float screenAngle = uTime * 0.055;
  float sc = cos(screenAngle);
  float ss = sin(screenAngle);
  vec2 grid = (gl_FragCoord.xy / uCell - 0.5);
  vec2 turned = mat2(sc, -ss, ss, sc) * grid;
  vec2 local = fract(turned) - 0.5;
  float dotDistance = length(local) * 2.0;
  float dotBit = step(dotDistance, 1.0 - luminance);

  float bit = mix(step(threshold, luminance), dotBit, uHalftone);
  bit = step(0.5, bit);

  fragColor = vec4(vec3(bit), 1.0);
}`

const createShader = (gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null => {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error('[dither-field] shader compile failed:', gl.getShaderInfoLog(shader))
    gl.deleteShader(shader)
    return null
  }
  return shader
}

const createFieldController = (canvas: HTMLCanvasElement): FieldController | null => {
  let gl = getSharedEffectsGL(canvas)
  if (!gl) return null

  let vertex: WebGLShader | null = null
  let fragment: WebGLShader | null = null
  let program: WebGLProgram | null = null
  let vao: WebGLVertexArrayObject | null = null

  let uResolution: WebGLUniformLocation | null = null
  let uTime: WebGLUniformLocation | null = null
  let uScale: WebGLUniformLocation | null = null
  let uContrast: WebGLUniformLocation | null = null
  let uWarp: WebGLUniformLocation | null = null
  let uVignette: WebGLUniformLocation | null = null
  let uRings: WebGLUniformLocation | null = null
  let uHalftone: WebGLUniformLocation | null = null
  let uCell: WebGLUniformLocation | null = null
  let uEnergy: WebGLUniformLocation | null = null

  let settings: FieldSettings = {
    cell: DEFAULT_CELL,
    contrast: DEFAULT_CONTRAST,
    halftone: DEFAULT_HALFTONE,
    rings: DEFAULT_RINGS,
    scale: DEFAULT_SCALE,
    speed: DEFAULT_SPEED,
    vignette: DEFAULT_VIGNETTE,
    warp: DEFAULT_WARP,
  }

  let phase = 0
  let destroyed = false
  let isContextLost = false
  let currentEnergy = 0

  function initGL(): boolean {
    if (!gl) return false
    vertex = createShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER)
    fragment = createShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
    if (!vertex || !fragment) return false

    program = gl.createProgram()
    if (!program) return false
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('[dither-field] program link failed:', gl.getProgramInfoLog(program))
      return false
    }

    const uniform = (name: string) => gl!.getUniformLocation(program!, name)
    uResolution = uniform('uResolution')
    uTime = uniform('uTime')
    uScale = uniform('uScale')
    uContrast = uniform('uContrast')
    uWarp = uniform('uWarp')
    uVignette = uniform('uVignette')
    uRings = uniform('uRings')
    uHalftone = uniform('uHalftone')
    uCell = uniform('uCell')
    uEnergy = uniform('uEnergy')

    vao = gl.createVertexArray()
    return true
  }

  if (!initGL()) return null

  const resize = () => {
    if (destroyed || !gl || isContextLost) return
    const rect = canvas.getBoundingClientRect()
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
    const width = Math.max(1, rect.width)
    const height = Math.max(1, rect.height)
    let pixelWidth = Math.max(1, Math.round(width * dpr))
    let pixelHeight = Math.max(1, Math.round(height * dpr))
    const pixels = pixelWidth * pixelHeight
    if (pixels > MAX_PIXELS) {
      const shrink = Math.sqrt(MAX_PIXELS / pixels)
      pixelWidth = Math.max(1, Math.round(pixelWidth * shrink))
      pixelHeight = Math.max(1, Math.round(pixelHeight * shrink))
    }
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth
      canvas.height = pixelHeight
    }
    gl.viewport(0, 0, pixelWidth, pixelHeight)
  }

  const draw = () => {
    if (destroyed || !gl || isContextLost || !program) return
    gl.useProgram(program)
    gl.bindVertexArray(vao)
    gl.uniform2f(uResolution, canvas.width, canvas.height)
    gl.uniform1f(uTime, phase)
    gl.uniform1f(uScale, settings.scale)
    gl.uniform1f(uContrast, settings.contrast)
    gl.uniform1f(uWarp, settings.warp)
    gl.uniform1f(uVignette, settings.vignette)
    gl.uniform1f(uRings, settings.rings)
    gl.uniform1f(uHalftone, settings.halftone)
    gl.uniform1f(uCell, settings.cell)
    gl.uniform1f(uEnergy, currentEnergy)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindVertexArray(null)
  }

  resize()
  draw()

  const onContextLost = (event: Event) => {
    event.preventDefault()
    isContextLost = true
  }

  const onContextRestored = () => {
    if (destroyed) return
    isContextLost = false
    gl = getSharedEffectsGL(canvas)
    if (initGL()) {
      resize()
      draw()
    }
  }

  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)

  return {
    destroy: () => {
      destroyed = true
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      if (gl) {
        if (vao) gl.deleteVertexArray(vao)
        if (program) gl.deleteProgram(program)
        if (vertex) gl.deleteShader(vertex)
        if (fragment) gl.deleteShader(fragment)
      }
      canvas.width = 0
      canvas.height = 0
    },
    render: () => {
      resize()
      draw()
    },
    resize: () => {
      resize()
      draw()
    },
    step: (dt: number, energy: number) => {
      currentEnergy = energy
      phase += dt * settings.speed
      draw()
    },
    setSettings: next => {
      settings = next
    },
  }
}

const DitherField = ({
  children,
  className,
  paused = false,
  scale = DEFAULT_SCALE,
  speed = DEFAULT_SPEED,
  contrast = DEFAULT_CONTRAST,
  warp = DEFAULT_WARP,
  vignette = DEFAULT_VIGNETTE,
  rings = DEFAULT_RINGS,
  halftone = DEFAULT_HALFTONE,
  cell = DEFAULT_CELL,
}: DitherFieldProps) => {
  const hostRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const controllerRef = useRef<FieldController | null>(null)
  const [isSupported, setIsSupported] = useState(true)
  const effects = useEffects()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const controller = createFieldController(canvas)
    controllerRef.current = controller
    setIsSupported(controller !== null)
    if (!controller) return

    const observer = new ResizeObserver(() => controller.resize())
    observer.observe(canvas)

    return () => {
      observer.disconnect()
      controller.destroy()
      controllerRef.current = null
    }
  }, [])

  useEffect(() => {
    const controller = controllerRef.current
    if (!controller) return
    const master = effects.intensity
    const layer = effects.layers
    controller.setSettings({
      cell: Math.max(cell, layer.cell || 1),
      contrast: Math.max(contrast * layer.contrast, 0.1),
      halftone: Math.min(Math.max(halftone + layer.halftone, 0), 1),
      rings: Math.max(rings * master, 0),
      scale: Math.max((scale * layer.scale) / 2.6, 0.1),
      speed: Math.max(speed * layer.speed * master, 0),
      vignette: Math.max(vignette * layer.vignette, 0),
      warp: Math.max(warp * (layer.caustics ? 1 : 0.2), 0),
    })
    controller.render()
  }, [cell, contrast, halftone, rings, scale, speed, vignette, warp, effects])

  useEffect(() => {
    const controller = controllerRef.current
    const host = hostRef.current
    if (!controller || !host || paused) return

    const unregister = registerEffect({
      id: `dither-${crypto.randomUUID()}`,
      element: host,
      onFrame: ctx => {
        const audioEnergy = (ctx.audio.rms * 0.7 + ctx.audio.low * 0.3) * effects.intensity
        controller.step(ctx.deltaTime, audioEnergy)
      },
      renderStatic: () => {
        controller.render()
      },
    })

    return unregister
  }, [paused, effects.intensity])

  return (
    <div className={cn('relative isolate overflow-hidden', className)} ref={hostRef}>
      {isSupported ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <canvas className="h-full w-full" ref={canvasRef} />
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            backgroundImage:
              'linear-gradient(45deg, #fff 25%, transparent 25% 75%, #fff 75%), linear-gradient(45deg, #fff 25%, transparent 25% 75%, #fff 75%)',
            backgroundPosition: '0 0, 3px 3px',
            backgroundSize: '6px 6px',
          }}
        />
      )}
      <div className="relative z-10 h-full">{children}</div>
    </div>
  )
}

export default DitherField
FILE_EOF

echo "==> 4. Writing src/renderer/components/Visualizer.tsx"
cat << 'FILE_EOF' > src/renderer/components/Visualizer.tsx
import { useEffect, useRef, useState } from 'react'
import { AudioLines, Square, Upload, ChevronDown } from 'lucide-react'
import { HStack, VStack, StackItem, Text, StatusDot } from '@astryxdesign/core'
import Button from './ui/code-button'
import IconButton from './ui/animated-icon-button'
import { useWorkspace } from '../lib/workspace'
import { publishSpectrum } from '../lib/audio'
import { onThemeChange } from '../lib/theme'
import { isMotionReduced } from '../lib/effects'

type Source = 'track' | 'mic' | 'desktop'

export default function Visualizer({ onCollapse }: { onCollapse: () => void }) {
  const containerRef = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const context = useRef<AudioContext | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const playerNode = useRef<MediaElementAudioSourceNode | null>(null)
  const inputNode = useRef<MediaStreamAudioSourceNode | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const objectURL = useRef('')
  const generation = useRef(0)
  const mounted = useRef(true)
  const painting = useRef(false)
  const isVisible = useRef(true)
  const wake = useRef<(() => void) | null>(null)

  const [source, setSource] = useState<Source>('track')
  const [active, setActive] = useState(false)
  const [track, setTrack] = useState('No track loaded')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { notify } = useWorkspace()

  function begin(): void {
    painting.current = true
    wake.current?.()
  }

  function stop(): void {
    generation.current++
    painting.current = false
    inputNode.current?.disconnect()
    inputNode.current = null
    stream.current?.getTracks().forEach(item => item.stop())
    stream.current = null
    audio.current?.pause()
    if (mounted.current) {
      setActive(false)
      setBusy(false)
    }
  }

  function ensureAudio(): void {
    if (!context.current) {
      context.current = new AudioContext()
      analyser.current = context.current.createAnalyser()
      analyser.current.fftSize = 2048
      analyser.current.smoothingTimeConstant = 0.78
      playerNode.current = context.current.createMediaElementSource(audio.current!)
      playerNode.current.connect(analyser.current)
      playerNode.current.connect(context.current.destination)
    }
  }

  async function capture(next: Source): Promise<void> {
    stop()
    setSource(next)
    setError('')
    if (next === 'track') return
    const token = generation.current
    setBusy(true)
    let captured: MediaStream | undefined
    try {
      captured =
        next === 'mic'
          ? await navigator.mediaDevices.getUserMedia({ audio: true })
          : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      if (!mounted.current || token !== generation.current) {
        captured.getTracks().forEach(item => item.stop())
        return
      }
      if (!captured.getAudioTracks().length) {
        throw new Error('No desktop audio track was provided. Enable system audio sharing, or use microphone / local track.')
      }
      ensureAudio()
      await context.current!.resume()
      if (!mounted.current || token !== generation.current) {
        captured.getTracks().forEach(item => item.stop())
        return
      }
      stream.current = captured
      inputNode.current = context.current!.createMediaStreamSource(captured)
      inputNode.current.connect(analyser.current!)
      captured.getTracks().forEach(item => item.addEventListener('ended', stop, { once: true }))
      begin()
      setActive(true)
    } catch (err) {
      captured?.getTracks().forEach(item => item.stop())
      if (mounted.current && token === generation.current) {
        setError(err instanceof Error ? err.message : String(err))
      }
    } finally {
      if (mounted.current && token === generation.current) setBusy(false)
    }
  }

  async function load(file?: File): Promise<void> {
    if (!file) return
    if (!/\.(mp3|wav|ogg|m4a|flac)$/i.test(file.name) || file.size > 100 * 1024 * 1024) {
      notify('Choose an audio track under 100 MB (MP3, WAV, OGG, M4A, FLAC).')
      return
    }
    stop()
    setSource('track')
    setError('')
    if (objectURL.current) URL.revokeObjectURL(objectURL.current)
    objectURL.current = URL.createObjectURL(file)
    audio.current!.src = objectURL.current
    setTrack(file.name)
    try {
      ensureAudio()
      await context.current!.resume()
      await audio.current!.play()
      begin()
      setActive(true)
    } catch (err) {
      setError(`Playback failed: ${String(err)}`)
    }
  }

  useEffect(() => {
    mounted.current = true
    const element = canvas.current!
    const parent = element.parentElement!
    let width = 0, height = 0, frame = 0, previous = 0
    const peaks = new Float32Array(40), hold = new Float32Array(40)
    const data = new Uint8Array(1024)

    let meterActive = '#dfeaf0'
    let meterMuted = '#20252a'
    let meterPeak = '#d7dee2'

    function updateTokens() {
      const style = getComputedStyle(element)
      meterActive = style.getPropertyValue('--meter-active').trim() || style.color || '#dfeaf0'
      meterMuted =
        style.getPropertyValue('--meter-muted').trim() ||
        style.getPropertyValue('--color-background-muted').trim() ||
        '#20252a'
      meterPeak = style.getPropertyValue('--meter-peak').trim() || style.getPropertyValue('--accent').trim() || '#d7dee2'
    }
    updateTokens()
    const offTheme = onThemeChange(updateTokens)

    const resize = () => {
      width = parent.clientWidth
      height = Math.max(70, parent.clientHeight)
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      element.width = width * dpr
      element.height = height * dpr
      element.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (!painting.current) rest()
    }
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(parent)

    const intersectionObserver = new IntersectionObserver(entries => {
      isVisible.current = entries.some(e => e.isIntersecting)
      if (!isVisible.current) {
        cancelAnimationFrame(frame)
      } else if (painting.current) {
        wake.current?.()
      }
    })
    if (containerRef.current) intersectionObserver.observe(containerRef.current)

    const render = (time: number) => {
      if (!painting.current) {
        rest()
        return
      }
      frame = requestAnimationFrame(render)
      if (document.hidden || !isVisible.current || time - previous < 32 || width < 10) return
      previous = time

      if (isMotionReduced()) {
        rest()
        return
      }

      draw()
    }

    function draw(): void {
      const ctx = element.getContext('2d')!
      ctx.clearRect(0, 0, width, height)
      const count = Math.max(12, Math.min(40, Math.floor(width / 9)))
      const segments = Math.max(8, Math.floor((height - 18) / 5))
      const barWidth = (width - 20) / count

      if (painting.current && analyser.current) {
        analyser.current.getByteFrequencyData(data)
      } else {
        data.fill(0)
      }

      const sampleRate = context.current?.sampleRate || 48000
      const nyquist = sampleRate / 2
      const binCount = 1024
      const fMin = 60
      const fMax = 16000

      for (let i = 0; i < count; i++) {
        const uStart = i / count
        const uEnd = (i + 1) / count
        const freqStart = fMin * Math.pow(fMax / fMin, uStart)
        const freqEnd = fMin * Math.pow(fMax / fMin, uEnd)

        const startBin = Math.max(1, Math.min(binCount - 1, Math.floor((freqStart / nyquist) * binCount)))
        const endBin = Math.max(startBin + 1, Math.min(binCount, Math.ceil((freqEnd / nyquist) * binCount)))

        let value = 0
        for (let bin = startBin; bin < endBin; bin++) {
          value = Math.max(value, data[bin])
        }

        const level = (value / 255) * segments
        if (level >= peaks[i]) {
          peaks[i] = level
          hold[i] = 16
        } else if (hold[i] > 0) {
          hold[i]--
        } else {
          peaks[i] = Math.max(0, peaks[i] - 0.25)
        }

        for (let j = 0; j < segments; j++) {
          ctx.fillStyle = j < level ? meterActive : meterMuted
          ctx.fillRect(10 + i * barWidth, height - 9 - j * 5, Math.max(2, barWidth - 3), 3)
        }
        if (peaks[i] > 0) {
          ctx.fillStyle = meterPeak
          ctx.fillRect(10 + i * barWidth, height - 9 - Math.floor(peaks[i]) * 5, Math.max(2, barWidth - 3), 2)
        }
      }
    }

    function rest(): void {
      cancelAnimationFrame(frame)
      data.fill(0)
      peaks.fill(0)
      hold.fill(0)
      if (width > 10) draw()
    }

    wake.current = () => {
      cancelAnimationFrame(frame)
      previous = 0
      frame = requestAnimationFrame(render)
    }

    const onVisibility = () => {
      if (document.hidden) cancelAnimationFrame(frame)
      else if (painting.current && isVisible.current) wake.current?.()
    }
    document.addEventListener('visibilitychange', onVisibility)
    resize()

    return () => {
      mounted.current = false
      stop()
      offTheme()
      resizeObserver.disconnect()
      intersectionObserver.disconnect()
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', onVisibility)
      wake.current = null
      playerNode.current?.disconnect()
      void context.current?.close()
      if (objectURL.current) URL.revokeObjectURL(objectURL.current)
    }
  }, [])

  const sourceName = source === 'mic' ? 'Microphone' : source === 'desktop' ? 'System audio' : track

  useEffect(() => {
    if (active && analyser.current) publishSpectrum({ analyser: analyser.current, label: sourceName })
    else publishSpectrum(null)
  }, [active, sourceName])

  useEffect(() => () => publishSpectrum(null), [])

  const fMin = 60, fMax = 16000
  const pos1k = `${Math.round((Math.log(1000 / fMin) / Math.log(fMax / fMin)) * 100)}%`

  return (
    <VStack
      as="section"
      ref={containerRef}
      className="widget"
      aria-label="Spectrum"
      gap={2}
      padding={3}
      style={{ height: '100%', overflow: 'hidden' }}
      onDragOver={event => event.preventDefault()}
      onDrop={event => {
        event.preventDefault()
        void load(event.dataTransfer.files[0])
      }}
    >
      <HStack gap={2} vAlign="center" style={{ flexShrink: 0 }}>
        <AudioLines style={{ width: 'var(--spacing-4)', height: 'var(--spacing-4)' }} />
        <Text data-masthead style={{ textTransform: 'none' }}>Spectrum</Text>
        <StackItem size="fill" />
        <StatusDot variant={active ? 'success' : 'neutral'} label={active ? 'Live' : 'Idle'} />
        <Text type="supporting" color="secondary">{active ? 'Live' : 'Idle'}</Text>
        <IconButton label="Collapse Spectrum" size="sm" variant="ghost" icon={<ChevronDown />} onClick={onCollapse} />
      </HStack>

      <VStack gap={1} style={{ flexShrink: 0 }}>
        <Text type="supporting" weight="medium" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sourceName}</Text>
        <Text type="supporting" color="secondary">{active ? 'Analysing · 2048-point FFT' : 'No signal connected'}</Text>
      </VStack>

      <VStack className="spectrum" style={{ flex: 1, minHeight: 'calc(var(--spacing-10) * 2)', position: 'relative' }}>
        <canvas ref={canvas} role="img" aria-label="Live audio frequency spectrum" />
        <div
          className="spectrum-axis"
          style={{
            position: 'absolute',
            inset: 'auto 10px 5px 10px',
            pointerEvents: 'none',
            fontSize: '9px',
            fontFamily: 'var(--font-mono)',
            color: 'var(--fg-3)',
          }}
        >
          <span style={{ position: 'absolute', left: '0%' }}>60 Hz</span>
          <span style={{ position: 'absolute', left: pos1k, transform: 'translateX(-50%)' }}>1k</span>
          <span style={{ position: 'absolute', right: '0%' }}>16k</span>
        </div>
      </VStack>

      <HStack gap={1} vAlign="center" style={{ flexShrink: 0 }}>
        <Button
          size="sm"
          label="Track"
          variant={source === 'track' ? 'secondary' : 'ghost'}
          style={{ flex: 1, minWidth: 0, paddingInline: 'var(--spacing-1)' }}
          aria-pressed={source === 'track'}
          onClick={() => {
            fileInput.current?.click()
          }}
        />
        <Button
          size="sm"
          label="Mic"
          variant={source === 'mic' ? 'secondary' : 'ghost'}
          style={{ flex: 1, minWidth: 0, paddingInline: 'var(--spacing-1)' }}
          aria-pressed={source === 'mic'}
          isDisabled={busy}
          onClick={() => void capture('mic')}
        />
        <Button
          size="sm"
          label="Screen"
          variant={source === 'desktop' ? 'secondary' : 'ghost'}
          style={{ flex: 1, minWidth: 0, paddingInline: 'var(--spacing-1)' }}
          aria-pressed={source === 'desktop'}
          isDisabled={busy}
          onClick={() => void capture('desktop')}
        />
        <IconButton size="sm" label="Stop audio capture" icon={<Square />} variant="ghost" onClick={stop} />
      </HStack>

      <audio
        ref={audio}
        controls
        aria-label="Audio playback"
        style={{ display: source === 'track' && objectURL.current ? 'block' : 'none', width: '100%', height: 'var(--size-element-md)' }}
        onPlay={() => {
          ensureAudio()
          void context.current?.resume()
          begin()
          setActive(true)
        }}
        onPause={() => {
          painting.current = false
          setActive(false)
        }}
        onEnded={() => {
          painting.current = false
          setActive(false)
        }}
      />
      <input
        ref={fileInput}
        type="file"
        accept=".mp3,.wav,.ogg,.m4a,.flac"
        hidden
        onChange={event => {
          const file = event.target.files?.[0]
          if (file) void load(file)
          event.target.value = ''
        }}
      />

      {error ? (
        <Text role="alert" type="supporting" style={{ color: 'var(--color-error)' }}>{error}</Text>
      ) : (
        <HStack gap={1} style={{ flexShrink: 0 }}>
          <Upload size={12} />
          <Text type="supporting" color="secondary">{busy ? 'Waiting for permission…' : 'Drop audio to analyse'}</Text>
        </HStack>
      )}
    </VStack>
  )
}
FILE_EOF

echo "==> 5. Writing src/renderer/components/GifDeck.tsx"
cat << 'FILE_EOF' > src/renderer/components/GifDeck.tsx
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown, ImageIcon, Pencil, Plus, Trash2, Upload, Play, Pause } from 'lucide-react'
import { HStack, VStack, StackItem, Text, TextInput } from '@astryxdesign/core'
import Button from './ui/code-button'
import IconButton from './ui/animated-icon-button'
import type { MediaAsset } from '../../shared/bridge'
import { mediaClient } from '../lib/media'
import { useWorkspace } from '../lib/workspace'
import { isMotionReduced } from '../lib/effects'

export default function GifDeck({ onCollapse }: { onCollapse: () => void }) {
  const [assets, setAssets] = useState<MediaAsset[]>([])
  const [index, setIndex] = useState(0)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)

  const picker = useRef<HTMLInputElement>(null)
  const stillCanvas = useRef<HTMLCanvasElement>(null)
  const dragCounter = useRef(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const { notify } = useWorkspace()

  const asset = assets.length ? assets[Math.min(index, assets.length - 1)] : undefined
  const motionReduced = isMotionReduced()

  useEffect(() => {
    let mounted = true
    void mediaClient
      .list()
      .then(items => {
        if (mounted) setAssets(items)
      })
      .catch(error => notify(String(error)))
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    if (!asset || isPlaying || !stillCanvas.current) return
    const canvas = stillCanvas.current
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = asset.url
    img.onload = () => {
      canvas.width = img.naturalWidth || 300
      canvas.height = img.naturalHeight || 200
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0)
    }
  }, [asset, isPlaying])

  async function upload(files: FileList | null): Promise<void> {
    if (!files || busy) return
    setBusy(true)
    let added = 0
    for (const file of Array.from(files)) {
      try {
        const item = await mediaClient.add(file)
        setAssets(previous => [...previous, item])
        added++
      } catch (error) {
        notify(String(error))
      }
    }
    if (added) {
      setIndex(assets.length)
      notify(`Cached ${added} image${added === 1 ? '' : 's'}.`)
    }
    setBusy(false)
  }

  async function rename(): Promise<void> {
    if (!asset) return
    const name = draft.trim()
    try {
      await mediaClient.rename(asset.id, name)
      setAssets(previous => previous.map(item => (item.id === asset.id ? { ...item, name } : item)))
      setEditing(false)
    } catch (error) {
      notify(String(error))
    }
  }

  async function remove(): Promise<void> {
    if (!asset) return
    try {
      await mediaClient.remove(asset.id)
      const nextAssets = assets.filter(item => item.id !== asset.id)
      setAssets(nextAssets)
      setIndex(prev => Math.min(prev, Math.max(0, nextAssets.length - 1)))
      setEditing(false)
    } catch (error) {
      notify(String(error))
    }
  }

  function handleKeyDown(event: React.KeyboardEvent): void {
    if (editing || assets.length < 2) return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setIndex((index + assets.length - 1) % assets.length)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      setIndex((index + 1) % assets.length)
    }
  }

  const shouldAnimate = isPlaying && !motionReduced

  return (
    <VStack
      as="section"
      gap={2}
      padding={3}
      style={{ height: '100%', overflow: 'hidden' }}
      aria-label="Media deck"
      className={`widget gif-panel${dragging ? ' dragging' : ''}`}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onDragEnter={event => {
        event.preventDefault()
        dragCounter.current++
        if (dragCounter.current === 1) setDragging(true)
      }}
      onDragOver={event => {
        event.preventDefault()
      }}
      onDragLeave={event => {
        event.preventDefault()
        dragCounter.current--
        if (dragCounter.current <= 0) {
          dragCounter.current = 0
          setDragging(false)
        }
      }}
      onDrop={event => {
        event.preventDefault()
        dragCounter.current = 0
        setDragging(false)
        void upload(event.dataTransfer.files)
      }}
    >
      <HStack gap={2} vAlign="center" style={{ flexShrink: 0 }}>
        <ImageIcon size={16} />
        <Text weight="medium">Media deck</Text>
        <StackItem size="fill" />
        <IconButton
          label="Upload local images"
          size="sm"
          variant="ghost"
          icon={<Plus />}
          isDisabled={busy}
          onClick={() => picker.current?.click()}
        />
        <IconButton
          label="Collapse Media deck"
          size="sm"
          variant="ghost"
          icon={<ChevronDown />}
          onClick={onCollapse}
        />
      </HStack>

      <VStack
        ref={stageRef}
        className="media-stage"
        hAlign="center"
        vAlign="center"
        style={{ flex: 1, minHeight: 'var(--spacing-10)', position: 'relative' }}
      >
        {asset ? (
          shouldAnimate ? (
            <img src={asset.url} alt={asset.name} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          ) : (
            <canvas
              ref={stillCanvas}
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
            />
          )
        ) : (
          <VStack gap={1} padding={2} hAlign="center">
            <Text type="supporting" weight="medium">No media yet</Text>
            <Text type="supporting" color="secondary" style={{ textAlign: 'center' }}>Drop GIF, WebP or PNG files.</Text>
          </VStack>
        )}

        {asset && asset.url.toLowerCase().endsWith('.gif') && (
          <div style={{ position: 'absolute', bottom: 6, right: 6, zIndex: 10 }}>
            <IconButton
              size="sm"
              variant="secondary"
              label={shouldAnimate ? 'Pause GIF' : 'Play GIF'}
              icon={shouldAnimate ? <Pause size={12} /> : <Play size={12} />}
              onClick={() => setIsPlaying(prev => !prev)}
            />
          </div>
        )}

        {dragging && (
          <VStack className="drop-target" hAlign="center" vAlign="center">
            <Upload size={18} />
            <Text>Release to add</Text>
          </VStack>
        )}
      </VStack>

      <HStack gap={1} style={{ flexShrink: 0 }}>
        {editing ? (
          <HStack
            as="form"
            gap={1}
            onSubmit={event => {
              event.preventDefault()
              void rename()
            }}
          >
            <TextInput
              label="Image label"
              isLabelHidden
              size="sm"
              hasAutoFocus
              value={draft}
              onChange={value => setDraft(value.slice(0, 120))}
              width="100%"
            />
            <Button label="Save" size="sm" type="submit" />
          </HStack>
        ) : (
          <>
            <Text type="supporting" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {asset?.name ?? 'Empty shelf'}
            </Text>
            {asset && (
              <IconButton
                label="Edit image label"
                size="sm"
                variant="ghost"
                icon={<Pencil />}
                onClick={() => {
                  setDraft(asset.name)
                  setEditing(true)
                }}
              />
            )}
            {asset && (
              <IconButton
                label="Remove image"
                size="sm"
                variant="ghost"
                icon={<Trash2 />}
                onClick={() => void remove()}
              />
            )}
          </>
        )}
      </HStack>

      <HStack hAlign="between" vAlign="center" style={{ flexShrink: 0 }}>
        <IconButton
          label="Previous image"
          size="sm"
          variant="ghost"
          icon={<ChevronLeft />}
          isDisabled={assets.length < 2}
          onClick={() => setIndex((index + assets.length - 1) % assets.length)}
        />
        <Text type="supporting" color="secondary">
          {asset ? `${index + 1} / ${assets.length}` : '0 images'}
        </Text>
        <IconButton
          label="Next image"
          size="sm"
          variant="ghost"
          icon={<ChevronRight />}
          isDisabled={assets.length < 2}
          onClick={() => setIndex((index + 1) % assets.length)}
        />
      </HStack>

      <HStack gap={1} style={{ flexShrink: 0 }}>
        <Upload size={12} />
        <Text type="supporting" color="secondary">Stored locally · Use Arrow keys to navigate</Text>
      </HStack>

      <input
        ref={picker}
        hidden
        type="file"
        multiple
        accept="image/gif,image/webp,image/png"
        onChange={event => {
          void upload(event.target.files)
          event.target.value = ''
        }}
      />
    </VStack>
  )
}
FILE_EOF

echo "==> 6. Patching src/renderer/components/AgentTerminal.tsx"
python3 - << 'PY_EOF'
with open('src/renderer/components/AgentTerminal.tsx', 'r') as f:
    content = f.read()

target = "webgl.onContextLoss(() => webgl.dispose())"
replacement = "webgl.onContextLoss(() => { webgl.dispose(); term.refresh(0, Math.max(0, term.rows - 1)) })"

if target in content:
    content = content.replace(target, replacement)
    with open('src/renderer/components/AgentTerminal.tsx', 'w') as f:
        f.write(content)
    print("AgentTerminal.tsx patched successfully.")
else:
    print("AgentTerminal.tsx already patched or target pattern not found.")
PY_EOF

echo "==> 7. Patching src/renderer/styles.css for meter tokens"
python3 - << 'PY_EOF'
with open('src/renderer/styles.css', 'r') as f:
    content = f.read()

meter_tokens = """  --star: #e6f4ff;

  /* Meter spectrum tokens: opaque ink and muted bar levels */
  --meter-active: #dfeaf0;
  --meter-muted: #20252a;
  --meter-peak: #d7dee2;"""

if '--meter-active' not in content:
    content = content.replace('--star: #e6f4ff;', meter_tokens)
    with open('src/renderer/styles.css', 'w') as f:
        f.write(content)
    print("styles.css patched successfully with meter tokens.")
else:
    print("styles.css already contains meter tokens.")
PY_EOF

echo "==> 8. Writing tests/contrast.test.ts"
cat << 'FILE_EOF' > tests/contrast.test.ts
import { describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const css = readFileSync(fileURLToPath(new URL('../src/renderer/styles.css', import.meta.url)), 'utf8')

interface Rgba { r: number; g: number; b: number; a: number }

function token(name: string): string {
  const match = css.match(new RegExp(`${name}:\\s*([^;]+);`))
  if (!match) throw new Error(`Missing ${name} in styles.css`)
  return match[1].trim()
}

function parse(value: string): Rgba {
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hex) {
    const digits = hex[1].length === 3 ? hex[1].split('').map(d => d + d).join('') : hex[1]
    return { r: parseInt(digits.slice(0, 2), 16), g: parseInt(digits.slice(2, 4), 16), b: parseInt(digits.slice(4, 6), 16), a: 1 }
  }
  if (!value.startsWith('rgb')) throw new Error(`Unsupported colour: ${value}`)
  const open = value.indexOf('(')
  let depth = 0
  let close = -1
  for (let index = open; index < value.length; index++) {
    if (value[index] === '(') depth++
    else if (value[index] === ')' && --depth === 0) { close = index; break }
  }
  if (close === -1) throw new Error(`Unbalanced colour: ${value}`)
  const body = value.slice(open + 1, close)
  const slash = body.indexOf('/')
  const channels = (slash === -1 ? body : body.slice(0, slash)).split(/[\s,]+/).filter(Boolean)
  return { r: Number(channels[0]), g: Number(channels[1]), b: Number(channels[2]), a: slash === -1 ? 1 : scalar(body.slice(slash + 1)) }
}

function scalar(input: string): number {
  const text = resolveVar(input.trim())
  const calc = text.match(/^calc\(\s*(.+?)\s*\)$/)
  return evaluate(calc ? calc[1] : text)
}

function evaluate(expression: string): number {
  const text = resolveVar(expression.trim())
  if (/^-?[\d.]+$/.test(text)) return Number(text)
  for (let index = text.length - 1; index > 0; index--) {
    const operator = text[index]
    if (operator !== '+' && operator !== '-' && operator !== '*') continue
    if (depthBefore(text, index) !== 0) continue
    const left = text.slice(0, index).trim()
    const right = text.slice(index + 1).trim()
    if (!left || !right) continue
    return operator === '*'
      ? evaluate(left) * evaluate(right)
      : evaluate(left) + (operator === '-' ? -1 : 1) * evaluate(right)
  }
  throw new Error(`Unsupported expression: ${expression}`)
}

function depthBefore(text: string, index: number): number {
  let depth = 0
  for (let position = 0; position < index; position++) {
    if (text[position] === '(') depth++
    else if (text[position] === ')') depth--
  }
  return depth
}

function resolveVar(value: string): string {
  const match = value.match(/^var\(\s*(--[\w-]+)\s*\)$/)
  return match ? token(match[1]) : value
}

function colour(name: string): Rgba {
  return parse(resolveVar(token(name)))
}

function relativeLuminance({ r, g, b }: Rgba): number {
  const channel = (raw: number) => {
    const value = raw / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function composite(foreground: Rgba, background: Rgba): Rgba {
  const a = Math.max(0, Math.min(1, foreground.a))
  return {
    r: Math.round(foreground.r * a + background.r * (1 - a)),
    g: Math.round(foreground.g * a + background.g * (1 - a)),
    b: Math.round(foreground.b * a + background.b * (1 - a)),
    a: 1,
  }
}

function contrast(foreground: Rgba, background: Rgba): number {
  const actualFg = composite(foreground, background)
  const a = relativeLuminance(actualFg)
  const b = relativeLuminance(background)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const scenarios: { name: string; surface: string; text: string[] }[] = [
  { name: 'terminal well', surface: '--well', text: ['--fg', '--fg-2', '--fg-3'] },
  { name: 'film back', surface: '--bg', text: ['--fg', '--fg-2', '--fg-3'] },
  { name: 'sidebar panel', surface: '--surface', text: ['--fg', '--fg-2', '--fg-3'] },
  { name: 'raised panel', surface: '--surface-3', text: ['--fg', '--fg-2', '--fg-3'] },
  { name: 'popover', surface: '--float', text: ['--fg', '--fg-2', '--fg-3'] },
  { name: 'title and tool bar', surface: '--bar-base', text: ['--fg', '--fg-2', '--fg-3'] },
  { name: 'control face', surface: '--surface-2', text: ['--fg', '--fg-2', '--fg-3'] },
]

describe('chassis contrast floor', () => {
  test('every text token clears WCAG AA on every surface', () => {
    const failures: string[] = []
    for (const scenario of scenarios) {
      const background = colour(scenario.surface)
      for (const name of scenario.text) {
        const ratio = contrast(parse(token(name)), background)
        if (ratio < 4.5) failures.push(`${name} on ${scenario.name}: ${ratio.toFixed(2)}:1`)
      }
    }
    expect(failures).toEqual([])
  })

  test('the ink slider cannot be tuned into an unreadable range', () => {
    const failures: string[] = []
    for (const ink of [0.75, 1, 1.15]) {
      const primary = parse(`rgb(238 241 242 / ${ink})`)
      const secondary = parse(`rgb(185 194 199 / ${0.55 + ink * 0.45})`)
      for (const scenario of scenarios) {
        const background = colour(scenario.surface)
        const top = contrast(primary, background)
        const mid = contrast(secondary, background)
        if (top < 4.5) failures.push(`ink ${ink}: --fg on ${scenario.name} is ${top.toFixed(2)}:1`)
        if (mid < 4.5) failures.push(`ink ${ink}: --fg-2 on ${scenario.name} is ${mid.toFixed(2)}:1`)
      }
    }
    expect(failures).toEqual([])
  })

  test('meter tokens clear contrast requirements', () => {
    const well = colour('--well')
    const surface = colour('--surface')
    const active = colour('--meter-active')
    const peak = colour('--meter-peak')
    expect(contrast(active, well)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(active, surface)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(peak, well)).toBeGreaterThanOrEqual(4.5)
  })

  test('every working-surface token has alpha 1', () => {
    const workingSurfaces = ['--bg', '--surface', '--surface-2', '--surface-3', '--float', '--well', '--bar-base', '--scrim']
    for (const name of workingSurfaces) {
      const c = colour(name)
      expect(c.a).toBe(1)
    }
  })

  test('glow effects appear only on indicator selectors', () => {
    const rules = css.split('}')
    const allowedIndicatorPatterns = [
      /\.dot/,
      /\.signal/,
      /\.connect-lamp/,
      /\.btn\.accent/,
      /\[data-status\]/,
      /StatusDot/,
      /indicator/,
    ]

    const failures: string[] = []
    for (const rule of rules) {
      const parts = rule.split('{')
      if (parts.length < 2) continue
      const selector = parts[0].trim()
      const body = parts[1].trim()

      const hasGlowShadow =
        /(box-shadow|text-shadow|filter):\s*[^;]*(color-mix|--indicator|--ok|--warn|--danger|--accent)[^;]*/.test(body)

      if (hasGlowShadow) {
        const isIndicator = allowedIndicatorPatterns.some(pattern => pattern.test(selector))
        if (!isIndicator) {
          failures.push(`Non-indicator selector with glow: ${selector}`)
        }
      }
    }
    expect(failures).toEqual([])
  })
})
FILE_EOF

echo "==> 9. Writing tests/dither-field.test.ts"
cat << 'FILE_EOF' > tests/dither-field.test.ts
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')
const component = read('../src/renderer/components/ui/dither-field.tsx')
const shader = (name: 'VERTEX_SHADER' | 'FRAGMENT_SHADER') =>
  component.match(new RegExp(`const ${name} = \`([\\s\\S]*?)\`\\n`))![1]!

const code = (glsl: string) => glsl.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')

const vertex = code(shader('VERTEX_SHADER'))
const fragment = code(shader('FRAGMENT_SHADER'))

describe('the splash field is genuinely monochrome and audio reactive', () => {
  it('binarises exactly once, and it is the last thing that happens', () => {
    const write = fragment.indexOf('fragColor = vec4(vec3(bit)')
    const finalBinarise = fragment.lastIndexOf('bit = step(0.5, bit)')
    const lastLuminance = fragment.lastIndexOf('luminance =')
    expect(finalBinarise).toBeGreaterThan(lastLuminance)
    expect(write).toBeGreaterThan(finalBinarise)
    expect(fragment.slice(write + 'fragColor = vec4(vec3(bit), 1.0);'.length).trim()).toBe('}')
  })

  it('applies uEnergy to luminance before the single final quantiser', () => {
    expect(fragment).toContain('uniform float uEnergy;')
    const energyIdx = fragment.indexOf('uEnergy')
    const finalBinarise = fragment.lastIndexOf('bit = step(0.5, bit)')
    expect(energyIdx).toBeLessThan(finalBinarise)
  })

  it('emits strictly achromatic binary output', () => {
    expect(fragment).toContain('fragColor = vec4(vec3(bit), 1.0)')
    expect(fragment).not.toMatch(/fragColor\s*=\s*vec4\s*\(\s*(?!vec3\(bit\))/)
    expect(fragment).not.toMatch(/vec3\s*\(\s*bit\s*,/)
  })
})

describe('the splash field is cheap enough to hold 120fps', () => {
  it('draws one fullscreen triangle with no vertex buffer', () => {
    expect(component).toContain('gl.drawArrays(gl.TRIANGLES, 0, 3)')
    expect(vertex).toContain('gl_VertexID')
    expect(vertex).not.toContain('in vec')
    expect(vertex).not.toContain('uniform mat4')
  })

  it('bounds the backing store and pins dpr to 1', () => {
    expect(component).toMatch(/const MAX_DPR = 1\b/)
    expect(component).toMatch(/const MAX_PIXELS = \d/)
    expect(component).toContain('MAX_PIXELS / pixels')
  })
})

describe('speed continuity and context lifecycle', () => {
  it('advances phase by dt * speed so speed changes do not jump', () => {
    expect(component).toContain('phase += dt * settings.speed')
    expect(component).toContain('gl.uniform1f(uTime, phase)')
  })

  it('registers both webglcontextlost and webglcontextrestored handlers', () => {
    expect(component).toContain("canvas.addEventListener('webglcontextlost'")
    expect(component).toContain("canvas.addEventListener('webglcontextrestored'")
    expect(component).toContain("canvas.removeEventListener('webglcontextrestored'")
  })
})
FILE_EOF

echo "==> 10. Writing tests/effects.test.ts"
cat << 'FILE_EOF' > tests/effects.test.ts
import { describe, expect, it } from 'vitest'
import { calculateTargetFps } from '../src/renderer/lib/effects'
import { readAudioBands } from '../src/renderer/lib/audio'

describe('effects load governor', () => {
  it('caps at 60 fps for 1 panel and drops to 20 fps or lower for 16 panels', () => {
    expect(calculateTargetFps(1)).toBe(60)
    expect(calculateTargetFps(16)).toBeLessThanOrEqual(20)
    expect(calculateTargetFps(24)).toBeLessThanOrEqual(20)
  })

  it('smoothly scales fps down as panel count increases', () => {
    const fps1 = calculateTargetFps(1)
    const fps4 = calculateTargetFps(4)
    const fps8 = calculateTargetFps(8)
    const fps16 = calculateTargetFps(16)
    expect(fps1).toBeGreaterThanOrEqual(fps4)
    expect(fps4).toBeGreaterThanOrEqual(fps8)
    expect(fps8).toBeGreaterThanOrEqual(fps16)
  })
})

describe('audio band reduction', () => {
  it('returns zeros when no analyser node is present', () => {
    const bands = readAudioBands(null)
    expect(bands).toEqual({
      low: 0,
      mid: 0,
      high: 0,
      rms: 0,
      onset: 0,
    })
  })

  it('correctly maps mock frequency data to normalized bands', () => {
    const mockData = new Uint8Array(1024)
    for (let i = 1; i < 20; i++) mockData[i] = 200

    const mockAnalyser = {
      frequencyBinCount: 1024,
      context: { sampleRate: 48000 },
      getByteFrequencyData: (arr: Uint8Array) => {
        arr.set(mockData)
      },
    } as unknown as AnalyserNode

    const bands = readAudioBands(mockAnalyser)
    expect(bands.low).toBeGreaterThan(0.5)
    expect(bands.rms).toBeGreaterThan(0)
    expect(bands.high).toBeLessThan(0.1)
  })
})
FILE_EOF

echo "==> Done applying patches!"
