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
