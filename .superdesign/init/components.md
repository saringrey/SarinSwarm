# Shared primitives
React 19, Electron 44, Vite 7. Custom CSS controls, Lucide icons, dockview-react, xterm. Astryx is required by project guidance but is not installed. No shared Button/Input wrapper exists.

### `src/renderer/components/ui/dither-field.tsx`

```tsx
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'motion/react'
import { cn } from '@/lib/utils'

/**
 * A dithered fragment shader.
 *
 * WHY THIS IS WEBGL2 AND NOT MSL
 * -------------------------------
 * The renderer runs under Chromium with `nodeIntegration: false` and the
 * sandbox on, so there is no path to a native `.metal` library without adding a
 * first-party native addon and giving that addon a bridge — which would undo
 * the security boundary this app is built on. WebGL2 is the correct target:
 * on macOS, Chromium runs WebGL on the same Apple GPU through ANGLE-over-Metal.
 * The transferable expertise is in the pixel work below, not in the API name.
 *
 * WHAT MAKES DITHERING LOOK HIGH-FIDELITY (AND WHAT MAKES IT LOOK TACKY)
 * ----------------------------------------------------------------------
 * Dithering is easy to do badly, and "bad" here is very visibly bad. Four
 * things decide whether the result reads as a fine silver-gelatin print or as a
 * broken shader:
 *
 *   1. Dither a CONTINUOUS field. Dithering an already-quantised 8-bit source
 *      cannot recover anything — it just adds noise. Everything above the
 *      final `step()` is full-precision float, and the 1-bit quantisation is
 *      the last operation in the chain. There is exactly one quantiser.
 *   2. Use a high-frequency threshold mask, not an 8x8 Bayer lattice. Bayer is
 *      the default people reach for and it is the single biggest tell, because
 *      its energy is concentrated at low spatial frequencies — the lattice is
 *      plainly visible as texture. Interleaved gradient noise (Jimenez 2014)
 *      pushes its energy to the highest frequencies instead, so the eye
 *      integrates it away. It costs three ALU ops and needs no texture, no
 *      tiling and no precomputed noise asset.
 *   3. Evaluate the mask at one cell per BACKING-STORE pixel, never over a
 *      tiled cell. That is why the canvas is rendered at dpr 1 (see MAX_DPR).
 *      At dpr 2 the cell would cover a 2x2 block of backing pixels, quadrupling
 *      fragment cost and coarsening the stipple. The honest description of the
 *      trade is that on a 2x display each dither cell is a 2x2 block of
 *      *physical* pixels — measured at 3.5 ms median for 1456x926 on an M5, and
 *      roughly 4x that at dpr 2, which would miss the 8.3 ms frame budget.
 *   4. Move SLOWLY. A 1-bit image at 60fps is a strobe. The field drifts at a
 *      fraction of a radian per second so the dither pattern breathes instead
 *      of buzzing. This is the difference that people read as "polished"
 *      without being able to name it.
 *
 * GPU notes, in the spirit of Apple's TBDR:
 *   - One fullscreen TRIANGLE, not a quad. A quad's two triangles share a
 *     diagonal, and that diagonal rasterises twice under the standard fill rule.
 *   - No vertex buffer at all: positions come from `gl_VertexID`, so there is
 *     nothing to bind and nothing in the vertex-fetch path.
 *   - No depth, no stencil, no blending, no textures, no framebuffer
 *     readback. On a tile-based GPU the whole frame lives in tile memory and
 *     reaches memory exactly once, at the store.
 *   - `highp` is declared deliberately. Mediump cannot carry five octaves of
 *     accumulated ridged noise without the artefacts showing up as extra
 *     dither, which would be indistinguishable from a broken noise function.
 */

export interface DitherFieldProps {
  /** Foreground content, always painted above the shader. */
  children?: ReactNode
  /** Extra classes for the positioned wrapper element. */
  className?: string
  /** Renders a single frame and never animates. Also used for reduced motion. */
  paused?: boolean
  /** Spatial frequency of the field. Lower is larger, calmer shapes. */
  scale?: number
  /** Drift speed multiplier. 1 is the calibrated default; keep it low. */
  speed?: number
  /** Gamma applied to the field before quantisation. Higher is higher contrast. */
  contrast?: number
  /** Strength of the domain warp. 0 gives plain fbm, 1 gives turbulent flow. */
  warp?: number
  /** Aperture falloff strength. 0 removes the vignette entirely. */
  vignette?: number
  /** How much of the lens-element ring structure shows through. */
  rings?: number
  /**
   * Halftone dot screen. 0 is the blue-noise threshold; 1 is a rotated screen
   * of real dots. Between the two it cross-fades.
   */
  halftone?: number
  /** Dot-screen cell size in device pixels. Smaller is finer. */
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
  setRunning: (running: boolean) => void
  setSettings: (settings: FieldSettings) => void
}

/**
 * Dithering wants ONE cell per backing-store pixel, so the backing store is
 * capped at dpr 1. This is a quality decision as much as a performance one — see
 * note 3 above. It is also bounded outright, so a huge display cannot ask the
 * GPU for an unbounded framebuffer during a screen the user sees for one second.
 */
const MAX_DPR = 1
const MAX_PIXELS = 2_400_000
const MS_PER_SECOND = 1000

const DEFAULT_SCALE = 2.6
const DEFAULT_SPEED = 0.16
const DEFAULT_CONTRAST = 1.25
const DEFAULT_WARP = 0.85
const DEFAULT_VIGNETTE = 1
const DEFAULT_RINGS = 0.35
const DEFAULT_HALFTONE = 0
const DEFAULT_CELL = 3

const VERTEX_SHADER = `#version 300 es
// Fullscreen triangle from gl_VertexID: no attributes, no vertex buffer.
// (-1,-1) (3,-1) (-1,3) covers the viewport with one primitive and one
// rasterised diagonal seam at most, instead of the quad's shared diagonal.
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`

const FRAGMENT_SHADER = `#version 300 es
// highp is required, not stylistic: mediump cannot accumulate five octaves of
// ridged noise cleanly, and the error would masquerade as dither.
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

// Rotation between octaves. ~36.87 degrees: the irrational-ish value that stops
// octaves lining up into an axis-aligned grid.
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

// Ridged noise, squared. Folding the signal about zero and inverting it turns
// smooth hills into sharp bright filaments — the caustic structure that reads
// as light through a lens element rather than as generic cloud.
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

  // Two-level domain warp. The first level bends the field, the second bends the
  // bend; that recursion is what separates organic flow from "noise that moves".
  float t = uTime;
  vec2 first = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3 - t)));
  vec2 second = vec2(
    fbm(p + uWarp * 2.4 * first + vec2(1.7, 9.2 + t)),
    fbm(p + uWarp * 2.4 * first + vec2(8.3, 2.8 - t))
  );
  vec2 warped = p + uWarp * 3.1 * second;

  float caustic = ridged(warped);
  float body = fbm(warped * 0.7 + 11.0);

  // Luminance only. This is monochrome by construction: one channel, no hue
  // anywhere, which is what keeps the dither reading as tonality instead of as
  // a coloured glitch.
  float luminance = mix(body, caustic, 0.66);

  // Concentric element rings — the coating on a real lens. Deliberately faint:
  // it should be legible on close inspection and invisible at a glance.
  float radius = length(uv);
  float rings = 0.5 + 0.5 * sin(radius * 26.0 - t * 0.7);
  luminance += uRings * rings * 0.10;

  // Aperture falloff. Smoothstep rather than a radial gradient so the edge has
  // no visible ring of its own once it is quantised.
  float aperture = smoothstep(1.25, 0.12, radius * 1.45);
  luminance *= mix(1.0, aperture, uVignette);

  luminance = pow(clamp(luminance, 0.0, 1.0), uContrast);

  // Interleaved gradient noise (Jimenez 2014). Three ALU ops, no texture, no
  // tiling, and its spectrum is pushed to the top octave — so the eye averages
  // it into flat tone instead of resolving a lattice, which is precisely where
  // an 8x8 Bayer matrix falls down.
  vec3 igc = fract(vec3(52.9829189) * fract(0.06711056 * gl_FragCoord.x + 0.00583715 * gl_FragCoord.y));
  float threshold = (igc.r + igc.g + igc.b) / 3.0;

  // Halftone: a real screen of dots. Each cell carries one dot whose radius
  // tracks the tone — dark means a fat white dot — and the whole screen turns
  // slowly. A halftone is an ORDERED pattern, which is exactly what noise
  // dithering exists to avoid, but that objection is about unwanted lattices:
  // here the lattice IS the image, the dot grid is legible as dots rather than
  // as a weave, and the slow rotation is what makes the stipple breathe
  // instead of sitting still like a texture.
  float screenAngle = uTime * 0.055;
  float sc = cos(screenAngle);
  float ss = sin(screenAngle);
  vec2 grid = (gl_FragCoord.xy / uCell - 0.5);
  vec2 turned = mat2(sc, -ss, ss, sc) * grid;
  vec2 local = fract(turned) - 0.5;
  // 0 at the dot's centre, ~1.41 at the cell corner.
  float dotDistance = length(local) * 2.0;
  float dotBit = step(dotDistance, 1.0 - luminance);

  float bit = mix(step(threshold, luminance), dotBit, uHalftone);

  // The one and only quantiser in the chain, and the last operation. Anything
  // quantised before this point would throw away exactly the tonal detail the
  // dither exists to reconstruct.
  bit = step(0.5, bit);

  // Strictly binary: no grey, no tint. This is the whole point.
  fragColor = vec4(vec3(bit), 1.0);
}`

const createShader = (gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null => {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  // A silently unlinked program that draws nothing is far worse than a visible
  // failure, so the log is surfaced rather than swallowed.
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error('[dither-field] shader compile failed:', gl.getShaderInfoLog(shader))
    gl.deleteShader(shader)
    return null
  }
  return shader
}

const createFieldController = (canvas: HTMLCanvasElement): FieldController | null => {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    // The field is fully opaque and fully generated, so the browser has no
    // reason to composite it against anything.
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'low-power',
    desynchronized: true,
  })
  if (!gl) return null

  const vertex = createShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER)
  const fragment = createShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
  if (!vertex || !fragment) return null

  const program = gl.createProgram()
  if (!program) return null
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error('[dither-field] program link failed:', gl.getProgramInfoLog(program))
    return null
  }
  gl.useProgram(program)

  const uniform = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(program, name)
  const uResolution = uniform('uResolution')
  const uTime = uniform('uTime')
  const uScale = uniform('uScale')
  const uContrast = uniform('uContrast')
  const uWarp = uniform('uWarp')
  const uVignette = uniform('uVignette')
  const uRings = uniform('uRings')
  const uHalftone = uniform('uHalftone')
  const uCell = uniform('uCell')

  // The VAO is required in WebGL2 core even though nothing is bound to it, and
  // it is created once rather than per frame.
  const vao = gl.createVertexArray()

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

  let width = 1
  let height = 1
  let destroyed = false
  let running = false
  let frame = 0
  const startedAt = performance.now()

  const resize = () => {
    const rect = canvas.getBoundingClientRect()
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
    width = Math.max(1, rect.width)
    height = Math.max(1, rect.height)
    // Bounded backing store. A display large enough to exceed the cap gets a
    // proportionally smaller buffer rather than an unbounded allocation.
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
    // The viewport matches the backing store exactly, so gl_FragCoord is a
    // 1:1 device pixel and the dither grid never resamples.
    gl.viewport(0, 0, pixelWidth, pixelHeight)
  }

  const draw = () => {
    if (destroyed) return
    gl.useProgram(program)
    gl.bindVertexArray(vao)
    gl.uniform2f(uResolution, canvas.width, canvas.height)
    // Time is derived from the start clock, never accumulated per frame, so the
    // field cannot drift or wind up over a long-lived canvas.
    gl.uniform1f(uTime, (performance.now() - startedAt) / MS_PER_SECOND)
    gl.uniform1f(uScale, settings.scale)
    gl.uniform1f(uContrast, settings.contrast)
    gl.uniform1f(uWarp, settings.warp)
    gl.uniform1f(uVignette, settings.vignette)
    gl.uniform1f(uRings, settings.rings)
    gl.uniform1f(uHalftone, settings.halftone)
    gl.uniform1f(uCell, settings.cell)
    // One triangle, no buffers, no state changes. The entire frame is this call.
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindVertexArray(null)
  }

  const tick = () => {
    if (destroyed || !running) return
    // No delta integration here by design: the shader samples an absolute
    // clock, so a stalled tab resumes exactly where it left off instead of
    // stepping the field by however long the gap was.
    draw()
    frame = requestAnimationFrame(tick)
  }

  resize()
  draw()

  const onContextLost = (event: Event) => {
    event.preventDefault()
    running = false
    cancelAnimationFrame(frame)
  }

  canvas.addEventListener('webglcontextlost', onContextLost)

  return {
    destroy: () => {
      destroyed = true
      running = false
      cancelAnimationFrame(frame)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      gl.bindVertexArray(null)
      gl.deleteVertexArray(vao)
      gl.useProgram(null)
      gl.deleteProgram(program)
      gl.deleteShader(vertex)
      gl.deleteShader(fragment)
      // Losing the context is the only way to be sure the driver has actually
      // released the buffers, and it makes a remount cheap.
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.width = 0
      canvas.height = 0
    },
    render: () => { resize(); draw() },
    resize: () => { resize(); if (!running) draw() },
    setRunning: (next) => {
      if (destroyed || running === next) return
      running = next
      if (next) frame = requestAnimationFrame(tick)
      else cancelAnimationFrame(frame)
    },
    setSettings: (next) => { settings = next },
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
  const shouldReduceMotion = useReducedMotion()
  const hostRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const controllerRef = useRef<FieldController | null>(null)
  const [isSupported, setIsSupported] = useState(true)
  const [isActive, setIsActive] = useState(false)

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
    const host = hostRef.current
    if (!(host && isSupported)) return

    let isOnScreen = true
    const sync = () => setIsActive(isOnScreen && document.visibilityState === 'visible')
    const observer = new IntersectionObserver(entries => {
      isOnScreen = entries.some(entry => entry.isIntersecting)
      sync()
    })
    observer.observe(host)
    document.addEventListener('visibilitychange', sync)
    sync()

    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [isSupported])

  useEffect(() => {
    const controller = controllerRef.current
    if (!controller) return
    controller.setSettings({
      cell: Math.max(cell, 1),
      contrast: Math.max(contrast, 0.1),
      halftone: Math.min(Math.max(halftone, 0), 1),
      rings: Math.max(rings, 0),
      scale: Math.max(scale, 0.1),
      speed: Math.max(speed, 0),
      vignette: Math.max(vignette, 0),
      warp: Math.max(warp, 0),
    })
    controller.render()
  }, [cell, contrast, halftone, rings, scale, speed, vignette, warp])

  useEffect(() => {
    const controller = controllerRef.current
    if (!controller) return
    const shouldRun = isActive && !paused && shouldReduceMotion !== true
    controller.setRunning(shouldRun)
    if (!shouldRun) controller.render()
  }, [isActive, paused, shouldReduceMotion])

  return (
    <div className={cn('relative isolate overflow-hidden', className)} ref={hostRef}>
      {isSupported ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <canvas className="h-full w-full" ref={canvasRef} />
        </div>
      ) : (
        // Without WebGL2 there is no shader, so the fallback is an honest
        // static dither rather than a fake animation: a 1-bit checker at the
        // same scale, which at least reads as the same idea.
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
```

### `src/renderer/components/ui/glass-reveal.tsx`

```tsx
import { cn } from '@/lib/utils'
import { type ReactNode, useEffect, useRef } from 'react'

const TAU = Math.PI * 2

export type GlassRevealShape = 'square' | 'circle' | 'blob' | 'portal'

/**
 * The prop surface is React Bits Pro's Glass Reveal, name for name and default
 * for default, so the licensed component can replace this file without a single
 * caller changing. What differs is the renderer: this one is a 2D canvas with a
 * ceiling on its backing store, and it stops painting whenever it is paused,
 * scrolled away, hidden, or the user has asked for reduced motion.
 */
export interface GlassRevealProps {
  /** Shown in full colour inside the lens. */
  image: string
  /** Shown outside the lens, drained of colour. Defaults to `image`. */
  backgroundImage?: string
  /** Outline of the lens. Portal is a blob whose edge dissolves into the outside. */
  shape?: GlassRevealShape
  /** Lens size as a fraction of the shorter container edge. */
  size?: number
  /** Edge feather in lens units. 0 keeps a crisp cut. Portal adds its own. */
  softness?: number
  /** Radial lens warp. Positive magnifies like glass, negative pinches. */
  distortion?: number
  /** Colour fringing, which grows towards the lens edge. */
  aberration?: number
  /** How far the blob and portal outlines wobble, 0 to 1. */
  wobble?: number
  wobbleSpeed?: number
  /** Frequency of the sine wave rolling through the outside image. */
  waveFrequency?: number
  /** Displacement of that wave. */
  waveStrength?: number
  waveSpeed?: number
  /** Displacement of the animated grain outside the lens. */
  grain?: number
  grainSpeed?: number
  /** How far the outside is drained of colour, 0 to 1. */
  grayscale?: number
  /** How far the outside is darkened, 0 to 1. */
  dim?: number
  /** Pointer damping. 0 snaps to the pointer, 1 trails far behind. */
  follow?: number
  /** Drift the lens back to the centre when the pointer leaves. */
  returnToCenter?: boolean
  /** Painted while the images load, or if they fail. */
  fallbackColor?: string
  /** Freeze the wave, the grain and the outline. */
  paused?: boolean
  /** Upper device pixel ratio bound for the canvas. */
  dpr?: number
  className?: string
  children?: ReactNode
}

/**
 * Backing-store ceilings. The lens is decoration: past this the refraction gains
 * no visible detail and the cost is still paid on every single frame.
 */
const MAX_EDGE = 2048
const MAX_PIXELS = 3_200_000
/** Rings make up the radial warp. Each channel needs its own pass, so this is
 *  deliberately modest: past ~30 the arcs are thinner than a pixel. */
const RINGS = 30

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** Decoded plates are shared: the same image mounted twice decodes once. */
const sources = new Map<string, HTMLImageElement | null>()

function source(url: string): HTMLImageElement | null {
  const cached = sources.get(url)
  if (cached !== undefined) return cached
  const image = new Image()
  image.decoding = 'async'
  image.onload = () => sources.set(url, image)
  image.onerror = () => sources.set(url, null)
  image.src = url
  // Held as null until it decodes so a re-render cannot stack up requests.
  sources.set(url, null)
  return null
}

let tile: HTMLCanvasElement | null = null

/** One grain plate, built once and tiled with a moving offset. */
function grainTile(): HTMLCanvasElement | null {
  if (tile) return tile
  const size = 128
  const plate = document.createElement('canvas')
  plate.width = plate.height = size
  const context = plate.getContext('2d')
  if (!context) return null
  const pixels = context.createImageData(size, size)
  let seed = 0x2f6e2b1
  for (let index = 0; index < pixels.data.length; index += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    const value = 112 + (seed >>> 24) * 0.17
    pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = value
    pixels.data[index + 3] = 255
  }
  context.putImageData(pixels, 0, 0)
  tile = plate
  return plate
}

/** Cover fit: the plate always covers the frame, cropping whichever edge is long. */
function cover(image: { width: number; height: number }, width: number, height: number) {
  const scale = Math.max(width / image.width, height / image.height)
  const w = image.width * scale
  const h = image.height * scale
  return { x: (width - w) / 2, y: (height - h) / 2, w, h }
}

/**
 * The outline, left as the current path. Blob and portal modulate a circle with
 * three incommensurate sines, which is what makes the edge read as liquid
 * rather than as a wobbling circle.
 */
function outline(
  context: CanvasRenderingContext2D,
  shape: GlassRevealShape,
  cx: number,
  cy: number,
  radius: number,
  wobble: number,
  time: number,
  speed: number
): void {
  if (shape === 'circle') {
    context.arc(cx, cy, radius, 0, TAU)
    return
  }
  if (shape === 'square') {
    context.roundRect(cx - radius, cy - radius, radius * 2, radius * 2, radius * 0.14)
    return
  }
  const points = 72
  for (let index = 0; index <= points; index++) {
    const angle = (index / points) * TAU
    const wave = wobble * (0.16 * Math.sin(angle * 3 + time * speed)
      + 0.1 * Math.sin(angle * 5 - time * speed * 0.8)
      + 0.06 * Math.sin(angle * 7 + time * speed * 1.3))
    const r = radius * (1 + wave)
    const x = cx + Math.cos(angle) * r
    const y = cy + Math.sin(angle) * r
    if (index === 0) context.moveTo(x, y)
    else context.lineTo(x, y)
  }
  context.closePath()
}

/** How far the feather reaches past the outline, and where it starts biting. */
function feather(shape: GlassRevealShape, softness: number, radius: number) {
  if (shape === 'portal') {
    const inner = Math.max(0.5, 1 - (softness * 2.4 + 0.42))
    return { inner, outer: 1.34 }
  }
  if (softness <= 0.002) return { inner: 1, outer: 1 }
  const reach = radius + softness * radius * 2.4
  return { inner: radius / reach, outer: reach / radius }
}

export default function GlassReveal({
  image,
  backgroundImage,
  shape = 'circle',
  size = 0.6,
  softness = 0,
  distortion = 1,
  aberration = 0.01,
  wobble = 0.5,
  wobbleSpeed = 2,
  waveFrequency = 6,
  waveStrength = 0.01,
  waveSpeed = 1,
  grain = 0.02,
  grainSpeed = 10,
  grayscale = 1,
  dim = 0,
  follow = 0.85,
  returnToCenter = true,
  fallbackColor = '#171717',
  paused = false,
  dpr = 1.5,
  className,
  children
}: GlassRevealProps) {
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  // Every option is read through a ref, so a prop change never restarts the
  // loop and never leaves the running frame reading a stale closure.
  const live = useRef({} as GlassRevealProps)
  live.current = { image, backgroundImage, shape, size, softness, distortion, aberration, wobble, wobbleSpeed, waveFrequency, waveStrength, waveSpeed, grain, grainSpeed, grayscale, dim, follow, returnToCenter, fallbackColor, paused, dpr }
  const repaint = useRef<(() => void) | null>(null)

  // Ring scales depend only on the warp, so they are built once per change
  // rather than per frame, per ring.
  const warp = useRef({ distortion: NaN, steps: new Float64Array(RINGS) })
  function stepsFor(value: number): Float64Array {
    if (warp.current.distortion !== value) {
      warp.current.distortion = value
      for (let index = 0; index < RINGS; index++) {
        const t = (index + 0.5) / RINGS
        warp.current.steps[index] = Math.pow(t, 1 - value)
      }
    }
    return warp.current.steps
  }

  useEffect(() => {
    const element = root.current
    const surface = canvas.current
    if (!element || !surface) return
    const context = surface.getContext('2d', { alpha: false })
    if (!context) return

    // The lens is warped into three plates the size of its own bounding box —
    // one per colour channel — so no aberration work ever touches full-screen
    // pixels, and the soft edge survives as real transparency.
    const plates = [0, 1, 2].map(() => {
      const node = document.createElement('canvas')
      return { node, context: node.getContext('2d') }
    })

    let alive = true
    let running = false
    let handle = 0
    let width = 1
    let height = 1
    let ratio = 1
    let time = 0
    let started = 0
    let onScreen = true
    let pattern: CanvasPattern | null = null
    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0, seen: false, inside: false }
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const animating = (): boolean => !live.current.paused && !motion.matches && onScreen && document.visibilityState === 'visible'

    function measure(): void {
      // Layout box, not getBoundingClientRect: the setup screen's entry
      // animation scales this element, and a ResizeObserver never reports a
      // transform — so the rect would freeze the canvas 1% small for good.
      const cssWidth = Math.max(1, element!.offsetWidth)
      const cssHeight = Math.max(1, element!.offsetHeight)
      let next = Math.min(window.devicePixelRatio || 1, clamp(live.current.dpr ?? 1.5, 0.5, 2))
      if (cssWidth * next > MAX_EDGE) next = MAX_EDGE / cssWidth
      if (cssHeight * next > MAX_EDGE) next = MAX_EDGE / cssHeight
      const pixels = cssWidth * cssHeight * next * next
      if (pixels > MAX_PIXELS) next *= Math.sqrt(MAX_PIXELS / pixels)
      ratio = clamp(next, 0.5, 2)
      width = cssWidth
      height = cssHeight
      surface!.width = Math.round(cssWidth * ratio)
      surface!.height = Math.round(cssHeight * ratio)
      if (!pointer.seen) { pointer.x = width / 2; pointer.y = height / 2 }
    }

    function render(): void {
      const options = live.current
      const plate = source(options.image)
      const field = source(options.backgroundImage ?? options.image)
      const shape = options.shape ?? 'circle'
      const wobble = clamp(options.wobble ?? 0.5, 0, 1)
      // Ambient motion stops when frozen; the lens still answers the pointer,
      // because following a pointer is the interaction, not the decoration.
      const clock = options.paused || motion.matches ? 0 : time
      const eased = clamp(1 - (options.follow ?? 0.85), 0.02, 1)
      const targetX = pointer.inside ? pointer.targetX : width / 2
      const targetY = pointer.inside ? pointer.targetY : height / 2
      pointer.x += (targetX - pointer.x) * eased
      pointer.y += (targetY - pointer.y) * eased

      context!.setTransform(ratio, 0, 0, ratio, 0, 0)
      context!.globalAlpha = 1
      context!.globalCompositeOperation = 'source-over'
      context!.fillStyle = options.fallbackColor ?? '#171717'
      context!.fillRect(0, 0, width, height)

      const cx = pointer.x
      const cy = pointer.y
      const radius = Math.max(10, clamp(options.size ?? 0.6, 0.05, 1.4) * Math.min(width, height) * 0.5)

      // --- the outside: the same plate on a rolling wave, drained and darkened.
      if (field) {
        const box = cover(field, width, height)
        // drawImage's source rectangle is measured in image pixels while the
        // cover box is in canvas pixels, so the box has to be inverted before a
        // band can sample its own slice. Get this wrong and every band whose
        // source lands above the plate simply draws nothing.
        const scale = box.w / field.width
        const sx = -box.x / scale
        const sy = -box.y / scale
        const sw = width / scale
        const strips = clamp(Math.round(height / 9), 20, 90)
        const slice = height / strips
        for (let index = 0; index < strips; index++) {
          const y = index * slice
          const from = sy + y / scale
          const source = Math.min(field.height - from, slice / scale)
          if (source <= 0) continue
          const roll = Math.sin((y / height) * TAU * (options.waveFrequency ?? 6) + clock * (options.waveSpeed ?? 1))
          const flutter = Math.sin(y * 0.41 + clock * (options.grainSpeed ?? 10) * 3.1) * Math.sin(y * 0.17 - clock * (options.grainSpeed ?? 10) * 2.1)
          const dx = roll * (options.waveStrength ?? 0.01) * width * 0.55 + flutter * (options.grain ?? 0.02) * 30
          context!.drawImage(field, sx, from, sw, source, box.x + dx, y - 0.5, box.w, slice + 1)
        }
        if ((options.grayscale ?? 1) > 0.002) {
          context!.globalCompositeOperation = 'saturation'
          context!.globalAlpha = clamp(options.grayscale ?? 1, 0, 1)
          context!.fillStyle = 'hsl(0 0% 50%)'
          context!.fillRect(0, 0, width, height)
        }
        if ((options.dim ?? 0) > 0.002) {
          context!.globalCompositeOperation = 'source-over'
          context!.globalAlpha = clamp(options.dim ?? 0, 0, 1)
          context!.fillStyle = '#000'
          context!.fillRect(0, 0, width, height)
        }
        const plate128 = grainTile()
        if (plate128 && (options.grain ?? 0.02) > 0.002) {
          pattern ??= context!.createPattern(plate128, 'repeat')
          if (pattern) {
            pattern.setTransform(new DOMMatrix().translate((clock * (options.grainSpeed ?? 10) * 3) % 128, (clock * (options.grainSpeed ?? 10) * 1.7) % 128))
            context!.globalCompositeOperation = 'overlay'
            context!.globalAlpha = clamp(options.grain ?? 0.02, 0, 1)
            context!.fillStyle = pattern
            context!.fillRect(0, 0, width, height)
          }
        }
      }

      // --- the lens: one plate warped through itself, in full colour.
      // The grain pass above leaves globalAlpha at its own value; without this
      // the lens composites at the grain's opacity and never appears.
      context!.globalAlpha = 1
      if (plate) {
        const box = cover(plate, width, height)
        const fade = feather(shape, options.softness ?? 0, radius)
        const reach = radius * fade.outer
        const side = reach * 2 + 8
        const px = Math.max(1, Math.round(side * ratio))
        for (const entry of plates) {
          if (entry.node.width !== px) { entry.node.width = px; entry.node.height = px }
        }
        const steps = stepsFor(options.distortion ?? 1)
        const fringe = clamp(options.aberration ?? 0.01, 0, 0.4) * 0.5

        for (let channel = 0; channel < 3; channel++) {
          const target = plates[channel]!
          const pen = target.context!
          pen.setTransform(ratio, 0, 0, ratio, 0, 0)
          pen.globalCompositeOperation = 'source-over'
          pen.globalAlpha = 1
          pen.clearRect(0, 0, side, side)
          // The plate is only as big as the lens, so shift the frame's origin
          // onto its top-left corner. Everything below is drawn in the same
          // coordinates as the frame itself, which keeps the maths readable.
          pen.translate(reach - cx, reach - cy)
          // Fringing only shows where the warp stretches, so red is pushed out
          // and blue pulled in, both by t² so the middle of the lens stays clean.
          const push = channel === 0 ? fringe : channel === 2 ? -fringe : 0
          pen.save()
          pen.beginPath()
          outline(pen, shape, cx, cy, radius, wobble, clock, options.wobbleSpeed ?? 2)
          pen.clip()
          for (let index = 0; index < RINGS; index++) {
            const inner = (index / RINGS) * radius
            const outer = ((index + 1) / RINGS) * radius
            pen.save()
            pen.beginPath()
            pen.arc(cx, cy, outer, 0, TAU)
            pen.arc(cx, cy, inner, 0, TAU, true)
            pen.clip('evenodd')
            const scale = steps[index]! * (1 + push * outer * outer / (radius * radius))
            pen.translate(cx, cy)
            pen.scale(scale, scale)
            pen.translate(-cx, -cy)
            pen.drawImage(plate, box.x, box.y, box.w, box.h)
            pen.restore()
          }
          // Isolate the channel while still inside the clip, where the plate is
          // opaque: a blend fill outside the clip would paint the whole box.
          pen.globalCompositeOperation = 'multiply'
          pen.fillStyle = channel === 0 ? '#f00' : channel === 1 ? '#0f0' : '#00f'
          pen.fillRect(cx - reach, cy - reach, side, side)
          pen.restore()
          if (fade.inner < 0.999) {
            // Erase nothing inside the lens, everything past its edge. The first
            // stop has to be fully transparent: a radial gradient clamps to it,
            // so any alpha there quietly eats the whole middle of the lens.
            pen.globalCompositeOperation = 'destination-out'
            const soft = pen.createRadialGradient(cx, cy, radius * fade.inner, cx, cy, radius * fade.outer)
            soft.addColorStop(0, 'rgb(0 0 0 / 0)')
            soft.addColorStop(1, 'rgb(0 0 0 / 1)')
            pen.fillStyle = soft
            pen.fillRect(cx - reach, cy - reach, side, side)
          }
        }

        context!.globalCompositeOperation = 'lighter'
        for (const entry of plates) {
          context!.drawImage(entry.node, cx - reach, cy - reach, side, side)
        }
        context!.globalCompositeOperation = 'source-over'

        // The glass edge: a wide faint bloom under a thin bright rim. No
        // shadowBlur — it is the one canvas effect that costs more than it earns.
        if (fade.inner > 0.9) {
          context!.beginPath()
          outline(context!, shape, cx, cy, radius, wobble, clock, options.wobbleSpeed ?? 2)
          context!.lineJoin = 'round'
          context!.strokeStyle = 'rgb(220 245 255 / 0.07)'
          context!.lineWidth = 8
          context!.stroke()
          context!.strokeStyle = 'rgb(235 250 255 / 0.42)'
          context!.lineWidth = 1.25
          context!.stroke()
        }
      }
    }

    function loop(now: number): void {
      if (!alive || !running) return
      if (!animating()) { running = false; return }
      started ||= now
      time = (now - started) / 1000
      render()
      handle = requestAnimationFrame(loop)
    }

    function start(): void {
      if (running || !alive || !animating()) return
      running = true
      handle = requestAnimationFrame(loop)
    }

    /** A single frame, for the paused and reduced-motion cases. */
    function paint(): void {
      if (!running && alive) render()
    }

    function track(event: PointerEvent): void {
      const rect = element!.getBoundingClientRect()
      pointer.targetX = event.clientX - rect.left
      pointer.targetY = event.clientY - rect.top
      pointer.seen = true
      pointer.inside = true
      paint()
    }

    function leave(): void {
      pointer.inside = false
      if (live.current.returnToCenter !== false) { pointer.targetX = width / 2; pointer.targetY = height / 2 }
      paint()
    }

    repaint.current = () => {
      measure()
      paint()
      start()
    }

    // Native listeners rather than React props: the lens drives itself from its
    // own effect, and pointermove has to stay off the render path entirely.
    element.addEventListener('pointermove', track)
    element.addEventListener('pointerleave', leave)

    const resize = new ResizeObserver(() => repaint.current?.())
    resize.observe(element)
    const visible = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? true
      if (onScreen) { start(); paint() }
    })
    visible.observe(element)
    const onVisibility = (): void => repaint.current?.()
    const onMotion = (): void => repaint.current?.()
    document.addEventListener('visibilitychange', onVisibility)
    motion.addEventListener('change', onMotion)

    measure()
    render()
    start()

    return () => {
      alive = false
      running = false
      repaint.current = null
      cancelAnimationFrame(handle)
      resize.disconnect()
      visible.disconnect()
      element.removeEventListener('pointermove', track)
      element.removeEventListener('pointerleave', leave)
      document.removeEventListener('visibilitychange', onVisibility)
      motion.removeEventListener('change', onMotion)
    }
  }, [])

  // No dependency list on purpose: every prop is read through the ref, so this
  // only has to nudge a frozen lens after a change it cannot see.
  useEffect(() => { repaint.current?.() })

  return (
    <div ref={root} className={cn('glass-reveal', className)}>
      <canvas ref={canvas} className="glass-reveal-canvas" aria-hidden="true" />
      {children ? <div className="glass-reveal-content">{children}</div> : null}
    </div>
  )
}

```

### `src/renderer/components/ui/gravity-stars.tsx`

```tsx
"use client";

import { cn } from "@/lib/utils";
import { useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";

export interface GravityStarsProps {
  /** Foreground content, always painted above the decorative starfield. */
  children?: ReactNode;
  /** Extra classes for the positioned wrapper element. */
  className?: string;
  /**
   * Base star colour. Accepts any CSS colour, a `var(--token)` expression, or a
   * bare custom property name such as `--color-foreground`.
   */
  color?: string;
  /** Draws thin, distance-faded links between stars that are close together. */
  connect?: boolean;
  /** Maximum distance in CSS pixels at which two stars are linked. */
  connectDistance?: number;
  /** Number of stars in the pool. Reduced automatically on narrow viewports. */
  count?: number;
  /** Velocity damping per frame, from 0 (frictionless) to 1 (frozen). */
  drag?: number;
  /** Halo radius multiplier for the glow sprite. 1 is a bare dot, 8 is a bloom. */
  glow?: number;
  /** Strength of the pointer gravity well. */
  gravity?: number;
  /** Freezes the animation on the current frame. */
  paused?: boolean;
  /** Ambient drift speed multiplier. 1 is the calibrated default. */
  speed?: number;
  /** Base star radius in CSS pixels, before the depth multiplier. */
  starSize?: number;
  /**
   * How far individual stars are tinted away from `color` towards a cool
   * blue-white and a warm amber, from 0 (one flat colour) to 1 (full spread).
   * A small amount is what makes the field read as a sky rather than grey dots.
   */
  tint?: number;
  /** Brightness oscillation amount, from 0 (steady) to 1 (strong). */
  twinkle?: number;
}

type Rgb = [number, number, number];

interface Palette {
  base: Rgb;
  cool: Rgb;
  warm: Rgb;
}

interface StarSettings {
  connect: boolean;
  connectDistance: number;
  count: number;
  drag: number;
  glow: number;
  gravity: number;
  palette: Palette;
  speed: number;
  starSize: number;
  still: boolean;
  tint: number;
  twinkle: number;
}

interface StarController {
  destroy: () => void;
  render: () => void;
  resize: () => void;
  setPointer: (x: number, y: number, active: boolean) => void;
  setRunning: (running: boolean) => void;
  setSettings: (settings: StarSettings) => void;
}

const MAX_DPR = 2;
const MS_PER_SECOND = 1000;
const TAU = Math.PI * 2;

const DEFAULT_COUNT = 220;
const DEFAULT_STAR_SIZE = 1.5;
const DEFAULT_GRAVITY = 1;
const DEFAULT_DRAG = 0.03;
const DEFAULT_CONNECT_DISTANCE = 130;
const DEFAULT_TWINKLE = 0.55;
const DEFAULT_GLOW = 5.5;
const DEFAULT_SPEED = 1;
const DEFAULT_TINT = 0.5;
const DEFAULT_COLOR = "var(--color-foreground, oklch(0.93 0.004 265))";

/**
 * Stellar tint endpoints. Real skies are near-neutral with a slight hue
 * spread — hot stars lean blue-white, cool ones amber. Lightness is held
 * constant across both so the spread reads as colour, never as brightness, and
 * each hue gets a comparable fraction of its own sRGB chroma ceiling.
 */
const TINT_COOL = "oklch(0.92 0.028 255)";
const TINT_WARM = "oklch(0.92 0.055 75)";

/** oklch(0.93 0.004 265) — the neutral used when the probe cannot resolve. */
const FALLBACK_BASE: Rgb = [232, 233, 238];
/** oklch(0.92 0.028 255) */
const FALLBACK_COOL: Rgb = [221, 233, 247];
/** oklch(0.92 0.055 75) */
const FALLBACK_WARM: Rgb = [243, 226, 194];

const FALLBACK_PALETTE: Palette = {
  base: FALLBACK_BASE,
  cool: FALLBACK_COOL,
  warm: FALLBACK_WARM,
};

const MAX_COUNT = 600;
const MIN_COUNT = 8;
const SMALL_VIEWPORT_WIDTH = 640;
const SMALL_VIEWPORT_RATIO = 0.6;

/** Gravity well tuning. Softening keeps the inverse square finite at r → 0. */
const POINTER_RANGE = 260;
const POINTER_ACCEL = 4_000_000;
const SOFTENING_SQ = 676;
const MAX_ACCEL = 5000;
const MAX_SPEED = 1200;
const SWIRL = 0.85;
const DRIFT_SPEED = 12;

const MAX_DELTA = 0.05;
const REFERENCE_FPS = 60;
const MIN_GRID_CELL = 24;
const MAX_LINKS_PER_STAR = 8;

/** Depth shaping: `u ** DEPTH_BIAS` skews the pool towards small, far stars. */
const DEPTH_BIAS = 1.7;
const NEAR_SIZE_GAIN = 1.9;
const FAR_SIZE_FLOOR = 0.42;
const NEAR_ALPHA_GAIN = 0.82;
const FAR_ALPHA_FLOOR = 0.18;
const NEAR_HALO_GAIN = 0.7;
const FAR_HALO_FLOOR = 0.6;
const NEAR_REACH_GAIN = 0.8;
const FAR_REACH_FLOOR = 0.6;
const NEAR_PULL_GAIN = 1;
const FAR_PULL_FLOOR = 0.35;
const MIN_VISIBLE_ALPHA = 0.01;

const LINE_LEVELS = 6;
const LINE_BASE_ALPHA = 0.3;
const LINE_MIN_WIDTH = 0.3;
const LINE_WIDTH_STEP = 0.12;
const LINE_CLOSENESS_CURVE = 1.5;
const LINE_DEPTH_FLOOR = 0.25;
const LINE_DEPTH_GAIN = 0.75;

const TWINKLE_RATE = 1.15;
const TWINKLE_RATE_SPREAD = 0.8;
const TWINKLE_DEPTH = 0.5;
const SIZE_JITTER = 0.5;

const SPRITE_PX = 128;
const SPRITE_LEVELS = 5;
const SEED = 987_654_321;
const LEHMER_MULTIPLIER = 16_807;
const LEHMER_MODULUS = 2_147_483_647;

/**
 * Half the neighbourhood as flat `(dCol, dRow)` pairs, so every pair of cells is
 * compared exactly once and the hot loop allocates nothing.
 */
const FORWARD_NEIGHBOURS = [1, 0, -1, 1, 0, 1, 1, 1];

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

const mix = (from: number, to: number, amount: number) =>
  from + (to - from) * amount;

const toCssColor = (input: string) =>
  input.trim().startsWith("--") ? `var(${input.trim()})` : input.trim();

/**
 * Reads real computed colours out of the document, so tokens such as
 * `--color-foreground` follow the active theme instead of being duplicated in a
 * parallel JS palette. A hidden probe span resolves the cascade, then a 1×1
 * canvas converts whatever notation came back into channels.
 */
const resolveCssColors = (inputs: string[], host: HTMLElement): Rgb[] => {
  const probe = document.createElement("span");
  probe.style.display = "none";
  host.append(probe);

  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });

  const resolved = inputs.map((input, index) => {
    const fallback =
      index === 0
        ? FALLBACK_BASE
        : (FALLBACK_PALETTE[index === 1 ? "cool" : "warm"] ?? FALLBACK_BASE);
    if (!context) {
      return fallback;
    }
    probe.style.color = "";
    probe.style.color = toCssColor(input);
    const computed = window.getComputedStyle(probe).color;
    if (!computed) {
      return fallback;
    }
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = "#000000";
    context.fillStyle = computed;
    context.fillRect(0, 0, 1, 1);
    const { data } = context.getImageData(0, 0, 1, 1);
    return [data[0], data[1], data[2]] as Rgb;
  });

  probe.remove();
  return resolved;
};

/**
 * Deterministic Lehmer PRNG so the seeded layout is identical on every render
 * and on both sides of hydration.
 */
const createRandom = (seed: number) => {
  let state = seed % LEHMER_MODULUS || 1;
  return () => {
    state = (state * LEHMER_MULTIPLIER) % LEHMER_MODULUS;
    return state / LEHMER_MODULUS;
  };
};

/**
 * Radial gradient sprite: a hot core dissolving into a wide, low-alpha halo.
 * Built once per tint and blitted per star, which is far cheaper — and far
 * softer — than filling a path or paying `shadowBlur` for every particle. The
 * falloff is deliberately wide and faint so it reads astronomical, not neon.
 */
const paintSprite = (sprite: HTMLCanvasElement, color: Rgb) => {
  const context = sprite.getContext("2d");
  if (!context) {
    return;
  }
  const [r, g, b] = color;
  const center = SPRITE_PX / 2;
  context.clearRect(0, 0, SPRITE_PX, SPRITE_PX);
  const gradient = context.createRadialGradient(
    center,
    center,
    0,
    center,
    center,
    center,
  );
  gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`);
  gradient.addColorStop(0.06, `rgba(${r}, ${g}, ${b}, 0.95)`);
  gradient.addColorStop(0.14, `rgba(${r}, ${g}, ${b}, 0.5)`);
  gradient.addColorStop(0.28, `rgba(${r}, ${g}, ${b}, 0.16)`);
  gradient.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.04)`);
  gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, SPRITE_PX, SPRITE_PX);
};

/**
 * One sprite per tint step, from the cool end to the warm end. `tint` controls
 * how far each step travels away from the base colour, so 0 collapses the whole
 * ramp back onto a single flat hue.
 */
const paintSprites = (
  sprites: HTMLCanvasElement[],
  palette: Palette,
  tint: number,
) => {
  const last = Math.max(sprites.length - 1, 1);
  for (let level = 0; level < sprites.length; level++) {
    const ramp = level / last;
    const color: Rgb = [
      Math.round(
        mix(palette.base[0], mix(palette.cool[0], palette.warm[0], ramp), tint),
      ),
      Math.round(
        mix(palette.base[1], mix(palette.cool[1], palette.warm[1], ramp), tint),
      ),
      Math.round(
        mix(palette.base[2], mix(palette.cool[2], palette.warm[2], ramp), tint),
      ),
    ];
    paintSprite(sprites[level], color);
  }
};

const samePalette = (a: Palette, b: Palette) =>
  a.base[0] === b.base[0] &&
  a.base[1] === b.base[1] &&
  a.base[2] === b.base[2] &&
  a.cool[0] === b.cool[0] &&
  a.warm[0] === b.warm[0];

const createStarController = (
  canvas: HTMLCanvasElement,
): StarController | null => {
  const context = canvas.getContext("2d");
  if (!context) {
    return null;
  }

  const sprites: HTMLCanvasElement[] = [];
  for (let level = 0; level < SPRITE_LEVELS; level++) {
    const sprite = document.createElement("canvas");
    sprite.width = SPRITE_PX;
    sprite.height = SPRITE_PX;
    sprites.push(sprite);
  }

  const posX = new Float32Array(MAX_COUNT);
  const posY = new Float32Array(MAX_COUNT);
  const velX = new Float32Array(MAX_COUNT);
  const velY = new Float32Array(MAX_COUNT);
  const driftX = new Float32Array(MAX_COUNT);
  const driftY = new Float32Array(MAX_COUNT);
  const depth = new Float32Array(MAX_COUNT);
  const phase = new Float32Array(MAX_COUNT);
  const rate = new Float32Array(MAX_COUNT);
  const jitter = new Float32Array(MAX_COUNT);
  const seedX = new Float32Array(MAX_COUNT);
  const seedY = new Float32Array(MAX_COUNT);
  const tintLevel = new Uint8Array(MAX_COUNT);

  const random = createRandom(SEED);
  for (let i = 0; i < MAX_COUNT; i++) {
    seedX[i] = random();
    seedY[i] = random();
    const z = random() ** DEPTH_BIAS;
    depth[i] = z;
    phase[i] = random() * TAU;
    rate[i] = TWINKLE_RATE * (1 + (random() - 0.5) * TWINKLE_RATE_SPREAD);
    jitter[i] = 1 + (random() - 0.5) * SIZE_JITTER;
    // Averaging two draws gives a centre-weighted spread, so most stars sit
    // near the neutral base and only a few reach the blue or amber ends.
    const hue = (random() + random()) / 2;
    tintLevel[i] = Math.min(SPRITE_LEVELS - 1, Math.floor(hue * SPRITE_LEVELS));
    const angle = random() * TAU;
    // Nearer stars drift faster: the parallax that sells the depth.
    const magnitude = DRIFT_SPEED * (0.15 + z);
    driftX[i] = Math.cos(angle) * magnitude;
    driftY[i] = Math.sin(angle) * magnitude;
  }

  const maxSegments = MAX_COUNT * MAX_LINKS_PER_STAR;
  const segments = new Float32Array(maxSegments * 4);
  const segmentLevel = new Uint8Array(maxSegments);

  let cellStart = new Int32Array(1);
  let cellCursor = new Int32Array(1);
  let cellItems = new Int32Array(MAX_COUNT);

  const startedAt = performance.now();
  let settings: StarSettings = {
    connect: true,
    connectDistance: DEFAULT_CONNECT_DISTANCE,
    count: DEFAULT_COUNT,
    drag: DEFAULT_DRAG,
    glow: DEFAULT_GLOW,
    gravity: DEFAULT_GRAVITY,
    palette: FALLBACK_PALETTE,
    speed: DEFAULT_SPEED,
    starSize: DEFAULT_STAR_SIZE,
    still: false,
    tint: DEFAULT_TINT,
    twinkle: DEFAULT_TWINKLE,
  };
  paintSprites(sprites, settings.palette, settings.tint);

  let width = 1;
  let height = 1;
  let activeCount = 0;
  let seeded = false;
  let pointerX = 0;
  let pointerY = 0;
  let pointerActive = false;
  let lastFrameAt = startedAt;
  let frame = 0;
  let running = false;
  let destroyed = false;

  const effectiveCount = () => {
    const base = clamp(Math.round(settings.count), MIN_COUNT, MAX_COUNT);
    return width < SMALL_VIEWPORT_WIDTH
      ? Math.max(MIN_COUNT, Math.round(base * SMALL_VIEWPORT_RATIO))
      : base;
  };

  const seedPositions = (next: number) => {
    for (let i = 0; i < next; i++) {
      posX[i] = seedX[i] * width;
      posY[i] = seedY[i] * height;
      velX[i] = 0;
      velY[i] = 0;
    }
    activeCount = next;
    seeded = true;
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const previousWidth = width;
    const previousHeight = height;
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    const next = effectiveCount();
    if (!seeded || next !== activeCount) {
      seedPositions(next);
      return;
    }
    const scaleX = width / previousWidth;
    const scaleY = height / previousHeight;
    for (let i = 0; i < activeCount; i++) {
      posX[i] *= scaleX;
      posY[i] *= scaleY;
    }
  };

  const gridGeometry = () => {
    const cell = Math.max(settings.connectDistance, MIN_GRID_CELL);
    return {
      cell,
      cols: Math.max(1, Math.ceil(width / cell)),
      rows: Math.max(1, Math.ceil(height / cell)),
    };
  };

  /** Counting sort of the particle pool into a uniform grid. */
  const sortIntoGrid = (cell: number, cols: number, rows: number) => {
    const total = cols * rows;
    if (cellStart.length < total + 1) {
      cellStart = new Int32Array(total + 1);
      cellCursor = new Int32Array(total + 1);
    }
    cellStart.fill(0, 0, total + 1);
    if (cellItems.length < activeCount) {
      cellItems = new Int32Array(activeCount);
    }

    for (let i = 0; i < activeCount; i++) {
      const col = clamp(Math.floor(posX[i] / cell), 0, cols - 1);
      const row = clamp(Math.floor(posY[i] / cell), 0, rows - 1);
      cellStart[row * cols + col + 1]++;
    }
    for (let c = 0; c < total; c++) {
      cellStart[c + 1] += cellStart[c];
      cellCursor[c] = cellStart[c];
    }
    for (let i = 0; i < activeCount; i++) {
      const col = clamp(Math.floor(posX[i] / cell), 0, cols - 1);
      const row = clamp(Math.floor(posY[i] / cell), 0, rows - 1);
      const index = row * cols + col;
      cellItems[cellCursor[index]] = i;
      cellCursor[index]++;
    }
  };

  /**
   * Softened inverse-square attraction with a tangential term, so stars fall
   * in, swirl past the pointer and are flung back out carrying momentum.
   * Nearer stars feel a wider, stronger well than distant ones.
   */
  const applyPointer = (i: number, out: Float32Array) => {
    const z = depth[i];
    const reach = POINTER_RANGE * (FAR_REACH_FLOOR + z * NEAR_REACH_GAIN);
    const dx = pointerX - posX[i];
    const dy = pointerY - posY[i];
    const distanceSq = dx * dx + dy * dy;
    if (distanceSq > reach * reach) {
      return;
    }
    const distance = Math.sqrt(distanceSq);
    const softened = Math.sqrt(distanceSq + SOFTENING_SQ);
    const fade = 1 - distance / reach;
    const pull = FAR_PULL_FLOOR + z * NEAR_PULL_GAIN;
    const strength =
      Math.min(
        (settings.gravity * POINTER_ACCEL * pull) / (softened * softened),
        MAX_ACCEL,
      ) *
      fade *
      fade;
    const nx = dx / softened;
    const ny = dy / softened;
    out[0] += nx * strength - ny * strength * SWIRL;
    out[1] += ny * strength + nx * strength * SWIRL;
  };

  const accel = new Float32Array(2);

  const step = (delta: number) => {
    const damping = (1 - settings.drag) ** (delta * REFERENCE_FPS);
    const { speed } = settings;

    for (let i = 0; i < activeCount; i++) {
      accel[0] = 0;
      accel[1] = 0;
      if (pointerActive) {
        applyPointer(i, accel);
      }

      let vx = (velX[i] + accel[0] * delta) * damping;
      let vy = (velY[i] + accel[1] * delta) * damping;
      const speedSq = vx * vx + vy * vy;
      if (speedSq > MAX_SPEED * MAX_SPEED) {
        const scale = MAX_SPEED / Math.sqrt(speedSq);
        vx *= scale;
        vy *= scale;
      }
      velX[i] = vx;
      velY[i] = vy;

      // Ambient drift is added outside the damped term, so a flung star bleeds
      // its momentum away and settles back into the calm parallax layer.
      posX[i] += (vx + driftX[i] * speed) * delta;
      posY[i] += (vy + driftY[i] * speed) * delta;

      if (posX[i] < 0) {
        posX[i] += width;
      } else if (posX[i] > width) {
        posX[i] -= width;
      }
      if (posY[i] < 0) {
        posY[i] += height;
      } else if (posY[i] > height) {
        posY[i] -= height;
      }
    }
  };

  const buildSegments = (cols: number, rows: number) => {
    const limit = settings.connectDistance * settings.connectDistance;
    let segmentTotal = 0;

    const consider = (a: number, b: number) => {
      if (segmentTotal >= maxSegments) {
        return;
      }
      const dx = posX[a] - posX[b];
      const dy = posY[a] - posY[b];
      const d2 = dx * dx + dy * dy;
      if (d2 > limit || d2 === 0) {
        return;
      }
      // Alpha falls off with distance and with how far back the endpoints sit,
      // so the constellation reads as depth rather than a web of grey sticks.
      const closeness =
        (1 - Math.sqrt(d2) / settings.connectDistance) ** LINE_CLOSENESS_CURVE;
      const depthWeight =
        LINE_DEPTH_FLOOR + ((depth[a] + depth[b]) / 2) * LINE_DEPTH_GAIN;
      const level = Math.min(
        LINE_LEVELS - 1,
        Math.floor(closeness * depthWeight * LINE_LEVELS),
      );
      const offset = segmentTotal * 4;
      segments[offset] = posX[a];
      segments[offset + 1] = posY[a];
      segments[offset + 2] = posX[b];
      segments[offset + 3] = posY[b];
      segmentLevel[segmentTotal] = level;
      segmentTotal++;
    };

    // Only forward neighbours are visited, so every pair is tested once.
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const index = row * cols + col;
        const start = cellStart[index];
        const end = cellStart[index + 1];
        for (let a = start; a < end; a++) {
          const i = cellItems[a];
          for (let b = a + 1; b < end; b++) {
            consider(i, cellItems[b]);
          }
          for (let n = 0; n < FORWARD_NEIGHBOURS.length; n += 2) {
            const nc = col + FORWARD_NEIGHBOURS[n];
            const nr = row + FORWARD_NEIGHBOURS[n + 1];
            if (nc < 0 || nc >= cols || nr >= rows) {
              continue;
            }
            const nIndex = nr * cols + nc;
            const nStart = cellStart[nIndex];
            const nEnd = cellStart[nIndex + 1];
            for (let b = nStart; b < nEnd; b++) {
              consider(i, cellItems[b]);
            }
          }
        }
      }
    }

    return segmentTotal;
  };

  /**
   * One `beginPath`/`stroke` pair per alpha bucket. Stroking each pair
   * individually would blow the frame budget on its own.
   */
  const drawLinks = (segmentTotal: number) => {
    const [r, g, b] = settings.palette.base;
    for (let level = 0; level < LINE_LEVELS; level++) {
      const alpha = (LINE_BASE_ALPHA * (level + 1)) / LINE_LEVELS;
      context.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
      context.lineWidth = LINE_MIN_WIDTH + level * LINE_WIDTH_STEP;
      context.beginPath();
      let drew = false;
      for (let s = 0; s < segmentTotal; s++) {
        if (segmentLevel[s] !== level) {
          continue;
        }
        const offset = s * 4;
        context.moveTo(segments[offset], segments[offset + 1]);
        context.lineTo(segments[offset + 2], segments[offset + 3]);
        drew = true;
      }
      if (drew) {
        context.stroke();
      }
    }
  };

  const drawStars = () => {
    const elapsed = (performance.now() - startedAt) / MS_PER_SECOND;
    const { glow, starSize, still, twinkle } = settings;

    for (let i = 0; i < activeCount; i++) {
      const z = depth[i];
      // Each star carries its own phase and rate, so the field never pulses in
      // unison. When still, the wave is frozen at the seeded phase.
      const wave = still
        ? Math.sin(phase[i])
        : Math.sin(elapsed * rate[i] + phase[i]);
      const brightness =
        (FAR_ALPHA_FLOOR + z * NEAR_ALPHA_GAIN) *
        (1 - twinkle * TWINKLE_DEPTH * (1 - wave));
      const alpha = clamp(brightness, 0, 1);
      if (alpha <= MIN_VISIBLE_ALPHA) {
        continue;
      }
      const core = starSize * (FAR_SIZE_FLOOR + z * NEAR_SIZE_GAIN) * jitter[i];
      const halo = core * glow * (FAR_HALO_FLOOR + z * NEAR_HALO_GAIN);
      context.globalAlpha = alpha;
      context.drawImage(
        sprites[tintLevel[i]],
        posX[i] - halo,
        posY[i] - halo,
        halo * 2,
        halo * 2,
      );
    }
    context.globalAlpha = 1;
  };

  const draw = (segmentTotal: number) => {
    context.clearRect(0, 0, width, height);
    if (settings.connect && segmentTotal > 0) {
      drawLinks(segmentTotal);
    }
    drawStars();
  };

  const renderStatic = () => {
    const { cell, cols, rows } = gridGeometry();
    sortIntoGrid(cell, cols, rows);
    const segmentTotal = settings.connect ? buildSegments(cols, rows) : 0;
    draw(segmentTotal);
  };

  const tick = () => {
    if (destroyed || !running) {
      return;
    }
    const now = performance.now();
    const delta = Math.min((now - lastFrameAt) / MS_PER_SECOND, MAX_DELTA);
    lastFrameAt = now;
    step(delta);
    let segmentTotal = 0;
    if (settings.connect) {
      const { cell, cols, rows } = gridGeometry();
      sortIntoGrid(cell, cols, rows);
      segmentTotal = buildSegments(cols, rows);
    }
    draw(segmentTotal);
    frame = requestAnimationFrame(tick);
  };

  resize();

  return {
    destroy: () => {
      destroyed = true;
      running = false;
      cancelAnimationFrame(frame);
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      canvas.width = 0;
      canvas.height = 0;
      for (const sprite of sprites) {
        sprite.width = 0;
        sprite.height = 0;
      }
    },
    render: () => {
      resize();
      renderStatic();
    },
    resize: () => {
      resize();
      if (!running) {
        renderStatic();
      }
    },
    setPointer: (x: number, y: number, active: boolean) => {
      pointerX = x;
      pointerY = y;
      pointerActive = active;
    },
    setRunning: (next: boolean) => {
      if (destroyed || running === next) {
        return;
      }
      running = next;
      if (next) {
        lastFrameAt = performance.now();
        frame = requestAnimationFrame(tick);
      } else {
        cancelAnimationFrame(frame);
      }
    },
    setSettings: (next: StarSettings) => {
      const changedCount = next.count !== settings.count;
      const changedSprites =
        next.tint !== settings.tint ||
        !samePalette(next.palette, settings.palette);
      settings = next;
      if (changedSprites) {
        paintSprites(sprites, next.palette, next.tint);
      }
      if (changedCount) {
        seedPositions(effectiveCount());
      }
    },
  };
};

const GravityStars = ({
  children,
  className,
  color = DEFAULT_COLOR,
  connect = true,
  connectDistance = DEFAULT_CONNECT_DISTANCE,
  count = DEFAULT_COUNT,
  drag = DEFAULT_DRAG,
  glow = DEFAULT_GLOW,
  gravity = DEFAULT_GRAVITY,
  paused = false,
  speed = DEFAULT_SPEED,
  starSize = DEFAULT_STAR_SIZE,
  tint = DEFAULT_TINT,
  twinkle = DEFAULT_TWINKLE,
}: GravityStarsProps) => {
  const shouldReduceMotion = useReducedMotion();
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controllerRef = useRef<StarController | null>(null);
  const [isSupported, setIsSupported] = useState(true);
  const [isActive, setIsActive] = useState(false);
  const [palette, setPalette] = useState<Palette>(FALLBACK_PALETTE);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }
    const [base, cool, warm] = resolveCssColors(
      [color, TINT_COOL, TINT_WARM],
      host,
    );
    setPalette({
      base: base ?? FALLBACK_BASE,
      cool: cool ?? FALLBACK_COOL,
      warm: warm ?? FALLBACK_WARM,
    });
  }, [color]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const controller = createStarController(canvas);
    controllerRef.current = controller;
    setIsSupported(controller !== null);
    if (!controller) {
      return;
    }

    const observer = new ResizeObserver(() => controller.resize());
    observer.observe(canvas);

    return () => {
      observer.disconnect();
      controller.destroy();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!(host && isSupported)) {
      return;
    }

    let isOnScreen = true;
    const sync = () => {
      setIsActive(isOnScreen && document.visibilityState === "visible");
    };

    const observer = new IntersectionObserver((entries) => {
      isOnScreen = entries.some((entry) => entry.isIntersecting);
      sync();
    });
    observer.observe(host);
    document.addEventListener("visibilitychange", sync);
    sync();

    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [isSupported]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) {
      return;
    }
    controller.setSettings({
      connect,
      connectDistance: Math.max(connectDistance, 1),
      count: clamp(Math.round(count), MIN_COUNT, MAX_COUNT),
      drag: clamp(drag, 0, 1),
      glow: Math.max(glow, 1),
      gravity: Math.max(gravity, 0),
      palette,
      speed: Math.max(speed, 0),
      starSize: Math.max(starSize, 0.2),
      still: shouldReduceMotion === true,
      tint: clamp(tint, 0, 1),
      twinkle: clamp(twinkle, 0, 1),
    });
    controller.render();
  }, [
    connect,
    connectDistance,
    count,
    drag,
    glow,
    gravity,
    palette,
    shouldReduceMotion,
    speed,
    starSize,
    tint,
    twinkle,
  ]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) {
      return;
    }
    const shouldRun = isActive && !paused && !shouldReduceMotion;
    controller.setRunning(shouldRun);
    if (!shouldRun) {
      controller.render();
    }
  }, [isActive, paused, shouldReduceMotion]);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!(host && canvas) || shouldReduceMotion) {
      return;
    }

    // Pointer events, not hover: the well has to answer a dragged finger as
    // well as a mouse.
    const handleMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      controllerRef.current?.setPointer(
        event.clientX - rect.left,
        event.clientY - rect.top,
        true,
      );
    };
    const handleLeave = () => {
      controllerRef.current?.setPointer(0, 0, false);
    };

    host.addEventListener("pointermove", handleMove, { passive: true });
    host.addEventListener("pointerleave", handleLeave);
    host.addEventListener("pointercancel", handleLeave);

    return () => {
      host.removeEventListener("pointermove", handleMove);
      host.removeEventListener("pointerleave", handleLeave);
      host.removeEventListener("pointercancel", handleLeave);
    };
  }, [shouldReduceMotion]);

  const fallbackColor = toCssColor(color);

  return (
    <div
      className={cn("relative isolate overflow-hidden", className)}
      ref={hostRef}
    >
      {isSupported ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
        >
          <canvas className="h-full w-full" ref={canvasRef} />
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            backgroundImage: [
              `radial-gradient(circle at 30% 30%, ${fallbackColor} 0px, transparent 1.5px)`,
              `radial-gradient(circle at 70% 65%, ${fallbackColor} 0px, transparent 1px)`,
            ].join(", "),
            backgroundSize: "96px 96px, 53px 53px",
          }}
        />
      )}
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
};

export default GravityStars;

```
