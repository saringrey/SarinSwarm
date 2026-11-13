import { useEffect, useRef, useState } from 'react'
import { ambientResting, onAmbientChange } from '../lib/ambient'
import { spectrumFeed } from '../lib/audio'
import { isReactiveShader, shaderStyles } from '../lib/live-shaders'
import { useThemedPreferences } from '../lib/preferences'

const vertexSource = `#version 300 es
precision highp float;
in vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`

const fragmentSource = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_pointer;
uniform float u_pointer_active;
uniform float u_intensity;
uniform float u_speed;
uniform float u_style;
uniform float u_audio;
uniform vec3 u_tint;
out vec4 outColor;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(cell);
  float b = hash(cell + vec2(1.0, 0.0));
  float c = hash(cell + vec2(0.0, 1.0));
  float d = hash(cell + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    value += noise(p) * amplitude;
    p = mat2(1.6, -1.2, 1.2, 1.6) * p;
    amplitude *= 0.5;
  }
  return value;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  vec2 p = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;
  float time = u_time * 0.16 * u_speed;
  if (u_style > 3.5) {
    vec2 sky = p + (u_pointer - 0.5) * u_pointer_active * 0.085;
    if (u_style < 4.5) {
      vec2 grid = sky * 66.0 + vec2(time * 0.7, time * 0.24);
      vec2 cell = floor(grid);
      float seed = hash(cell);
      vec2 center = vec2(hash(cell + 8.4), hash(cell - 3.2)) * 0.62 + 0.19;
      float star = exp(-length(fract(grid) - center) * (12.0 + seed * 9.0));
      float twinkle = 0.6 + 0.4 * sin(time * (2.0 + seed * 4.0) + seed * 42.0);
      float nebula = pow(fbm(sky * 3.7 + vec2(time * 0.13, 0.0)), 3.5);
      vec3 light = vec3(0.64, 0.78, 1.0) * star * step(0.78, seed) * (twinkle + u_audio);
      light += vec3(0.29, 0.24, 0.53) * nebula * (0.65 + u_audio);
      outColor = vec4(clamp(light * u_intensity, 0.0, 1.0), 1.0);
    } else {
      float arc = 0.10 + sin(sky.x * 3.0 + time * 0.9) * 0.16;
      float curtain = sky.y - arc + 0.065 * sin(sky.x * 9.0 - time);
      float threads = 0.42 + 0.58 * fbm(vec2(sky.x * 26.0 + time, sky.y * 2.0));
      float glow = exp(-abs(curtain) * 8.0) * threads;
      float edge = exp(-abs(curtain) * 34.0) * threads;
      vec3 light = mix(vec3(0.32, 0.14, 0.65), vec3(0.16, 0.83, 0.62), smoothstep(-0.12, 0.12, curtain));
      outColor = vec4(light * (glow * 0.45 + edge * 0.4) * u_intensity * (0.75 + u_audio), 1.0);
    }
    return;
  }
  if (u_style > 2.5) {
    vec2 point = p;
    vec2 cursor = (u_pointer - uv) * vec2(u_resolution.x / u_resolution.y, 1.0);
    float wake = exp(-dot(cursor, cursor) * 18.0) * u_pointer_active;
    point += cursor * wake * 0.42;
    vec2 drift = vec2(time * 0.56, -time * 0.28);
    float warp = fbm(point * 2.4 + drift);
    float mist = fbm(point * vec2(3.1, 5.2) + vec2(warp * 2.8, warp * 4.2) - drift);
    float ridge = sin(point.y * 12.0 + warp * 8.0 + time + u_audio * 1.5);
    float ribbons = exp(-abs(ridge) * 5.0) * smoothstep(0.36, 0.74, mist);
    float glow = smoothstep(0.27, 0.72, mist);
    float veilLight = (glow * 0.31 + ribbons * 0.68) * (0.76 + u_audio * 0.9);
    veilLight += wake * (0.10 + glow * 0.19);
    float vignette = 1.0 - smoothstep(0.27, 0.71, length(uv - 0.5)) * 0.76;
    outColor = vec4(vec3(clamp(veilLight * vignette * u_intensity, 0.0, 1.0)), 1.0);
    return;
  }
  float pointerDistance = distance(uv, u_pointer);
  float cursorField = exp(-pointerDistance * pointerDistance * 34.0) * u_pointer_active;
  float field = fbm(vec2(p.x * 2.8 + time * 0.28, p.y * 2.1 - time * 0.13));
  float curve = 0.08
    + 0.14 * sin(p.x * 3.4 + time * 0.74 + field * 2.3)
    + 0.045 * sin(p.x * 7.6 - time * 0.48 + field * 1.8)
    + (field - 0.5) * 0.17
    + 0.035 * sin((uv.x - u_pointer.x) * 8.0 + time * 1.8) * cursorField;
  float distanceToFold = p.y - curve;
  float veil = exp(-distanceToFold * distanceToFold * 11.0);
  float threads = pow(max(0.0, 1.0 - abs(sin(distanceToFold * 34.0 + field * 3.2))), 13.0)
    * exp(-distanceToFold * distanceToFold * 4.2);
  float glint = pow(max(0.0, sin(p.x * 2.1 - p.y * 1.7 + field * 5.0 + time * 1.8)), 16.0) * veil;
  float sideLight = exp(-pow((uv.x - 0.34) * 2.1, 2.0)) * 0.35;
  float pointerRing = exp(-pow((pointerDistance - 0.12) * 22.0, 2.0)) * u_pointer_active;

  vec3 color = vec3(0.018, 0.022, 0.032);
  if (u_style < 0.5) {
    color += vec3(0.045, 0.085, 0.13) * sideLight;
    color += vec3(0.075, 0.18, 0.27) * veil * (0.42 + field * 0.48);
    color += vec3(0.34, 0.66, 0.9) * threads * 0.43;
    color += vec3(0.72, 0.91, 1.0) * glint * 0.38;
    color += vec3(0.18, 0.4, 0.64) * cursorField * 0.58;
    color += vec3(0.36, 0.72, 1.0) * pointerRing * 0.24;
  } else if (u_style < 1.5) {
    float grain = pow(field, 2.2) * (0.55 + 0.45 * sin((p.x + p.y) * 24.0 + time * 2.0));
    color += u_tint * grain * 0.58 + u_tint * cursorField * 0.38;
  } else if (u_style < 2.5) {
    float contour = pow(max(0.0, 1.0 - abs(fract(field * 18.0) - 0.5) * 2.0), 10.0);
    color += u_tint * contour * 0.66 + u_tint * veil * 0.2;
  }
  color *= 0.82 + 0.18 * smoothstep(0.0, 0.9, uv.y);
  color *= 1.0 - 0.30 * smoothstep(0.58, 1.0, uv.x);
  color *= 0.62 + u_tint * 0.88;
  float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(luminance), color, 1.32);
  color = pow(max(color * (1.38 * u_intensity), vec3(0.0)), vec3(0.88));
  outColor = vec4(min(color, vec3(1.0)), 1.0);
}
`

function customFragment(source: string): string {
  return `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_pointer;
uniform float u_pointer_active;
uniform float u_intensity;
uniform float u_speed;
uniform float u_audio;
uniform vec3 u_tint;
out vec4 outColor;
#line 1
${source}
#line 10000
void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  vec2 pointer = mix(vec2(0.5), u_pointer, u_pointer_active);
  vec3 color = shade(uv, u_time * u_speed, pointer, u_audio, u_tint);
  outColor = vec4(clamp(color * u_intensity, 0.0, 1.0), 1.0);
}`
}

export function validateCustomShader(source: string): string | null {
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) return 'WebGL 2 is unavailable.'
  const shader = gl.createShader(gl.FRAGMENT_SHADER)
  if (!shader) {
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return 'Could not create a fragment shader.'
  }
  gl.shaderSource(shader, customFragment(source))
  gl.compileShader(shader)
  const error = gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? null : gl.getShaderInfoLog(shader)?.trim() || 'Could not compile shader.'
  gl.deleteShader(shader)
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return error
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

export default function SplashShader({ variant = 'splash', previewSource }: { variant?: 'splash' | 'chrome' | 'preview'; previewSource?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const prefs = useThemedPreferences()
  const [generation, setGeneration] = useState(0)
  const enabled = variant === 'preview' || prefs.shaderEnabled
  const source = previewSource ?? prefs.shaderSource

  useEffect(() => {
    if (!enabled || prefs.shaderIntensity <= 0) return
    const surface = host.current
    const canvas = surface?.querySelector('canvas')
    if (!surface || !canvas) return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: 'low-power'
    })
    if (!gl) {
      surface.dataset.shaderStatus = 'fallback'
      return
    }

    const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource)
    const fragment = compileShader(gl, gl.FRAGMENT_SHADER, prefs.shaderStyle === 'custom' ? customFragment(source) : fragmentSource)
    const program = gl.createProgram()
    if (!vertex || !fragment || !program) {
      if (vertex) gl.deleteShader(vertex)
      if (fragment) gl.deleteShader(fragment)
      if (program) gl.deleteProgram(program)
      surface.dataset.shaderStatus = 'fallback'
      return
    }

    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    gl.deleteShader(vertex)
    gl.deleteShader(fragment)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      surface.dataset.shaderStatus = 'fallback'
      return
    }

    const buffer = gl.createBuffer()
    if (!buffer) {
      gl.deleteProgram(program)
      surface.dataset.shaderStatus = 'fallback'
      return
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.useProgram(program)
    const position = gl.getAttribLocation(program, 'a_position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    const resolution = gl.getUniformLocation(program, 'u_resolution')
    const clock = gl.getUniformLocation(program, 'u_time')
    const pointer = gl.getUniformLocation(program, 'u_pointer')
    const pointerActive = gl.getUniformLocation(program, 'u_pointer_active')
    const intensity = gl.getUniformLocation(program, 'u_intensity')
    const speed = gl.getUniformLocation(program, 'u_speed')
    const style = gl.getUniformLocation(program, 'u_style')
    const tint = gl.getUniformLocation(program, 'u_tint')
    const audio = gl.getUniformLocation(program, 'u_audio')
    const styleIndex = shaderStyles.findIndex(style => style.value === prefs.shaderStyle)
    const reactive = isReactiveShader(prefs.shaderStyle)
    const samples = new Uint8Array(256)
    let audioLevel = 0
    const cleanColor=prefs.shaderColor.replace('#','')
    const tintColor=[0,2,4].map(offset=>parseInt(cleanColor.slice(offset,offset+2),16)/255) as [number,number,number]
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    const motionStatus = () => reducedMotion.matches || prefs.reducedMotion ? 'reduced-motion' : 'webgl2'
    surface.dataset.shaderStatus = motionStatus()

    let frameCount = 0
    let disposed = false
    let animationFrame = 0
    let lastDraw = -Infinity
    let targetX = 0.5, targetY = 0.5, currentX = 0.5, currentY = 0.5
    let targetActive = 0, currentActive = 0
    const draw = (time: number) => {
      if (disposed || gl.isContextLost()) return
      // Every frame the shader draws makes the compositor redraw the whole window, glass blur
      // included, so the header strip keeps to 30 frames a second on any display.
      if ((reactive || variant === 'chrome') && time - lastDraw < 31) {
        if (!ambientResting()) animationFrame = window.requestAnimationFrame(draw)
        return
      }
      lastDraw = time
      const bounds = canvas.getBoundingClientRect()
      const ratio = reactive ? 0.7 : Math.min(window.devicePixelRatio || 1, variant === 'chrome' ? 1 : 1.35)
      const width = Math.max(1, Math.round(bounds.width * ratio))
      const height = Math.max(1, Math.round(bounds.height * ratio))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
        gl.viewport(0, 0, width, height)
      }
      const motionOff = reducedMotion.matches || prefs.reducedMotion
      const easing = motionOff ? 1 : 0.13
      currentX += (targetX - currentX) * easing
      currentY += (targetY - currentY) * easing
      currentActive += (targetActive - currentActive) * easing
      gl.uniform2f(resolution, width, height)
      gl.uniform1f(clock, motionOff ? 0 : time * 0.001)
      gl.uniform2f(pointer, currentX, currentY)
      gl.uniform1f(pointerActive, reactive && motionOff ? 0 : currentActive)
      gl.uniform1f(intensity,prefs.shaderIntensity)
      gl.uniform1f(speed,prefs.shaderSpeed)
      gl.uniform1f(style,styleIndex)
      const analyser = reactive && !motionOff ? spectrumFeed()?.analyser : undefined
      let energy = 0
      if (analyser) {
        analyser.getByteTimeDomainData(samples)
        for (const sample of samples) energy += ((sample - 128) / 128) ** 2
      }
      const targetLevel = Math.min(1, Math.sqrt(energy / samples.length) * 4)
      audioLevel += (targetLevel - audioLevel) * (targetLevel > audioLevel ? 0.26 : 0.10)
      gl.uniform1f(audio, motionOff ? 0 : audioLevel)
      gl.uniform3f(tint,...tintColor)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      frameCount += 1
      if (frameCount % 12 === 0) canvas.dataset.shaderFrame = String(frameCount)
      if (!motionOff && !ambientResting()) animationFrame = window.requestAnimationFrame(draw)
    }
    const render = () => {
      window.cancelAnimationFrame(animationFrame)
      lastDraw = -Infinity
      draw(performance.now())
    }
    const onPointerMove = (event: PointerEvent) => {
      const bounds = canvas.getBoundingClientRect()
      const inside = event.clientX >= bounds.left && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom
      targetActive = prefs.shaderPointer && inside ? 1 : 0
      if (inside) {
        targetX = (event.clientX - bounds.left) / Math.max(1, bounds.width)
        targetY = 1 - (event.clientY - bounds.top) / Math.max(1, bounds.height)
      }
      surface.dataset.pointerActive = String(inside)
      if (!reactive && (reducedMotion.matches || prefs.reducedMotion)) render()
    }
    const onPointerLeave = () => {
      targetActive = 0
      surface.dataset.pointerActive = 'false'
      if (!reactive && (reducedMotion.matches || prefs.reducedMotion)) render()
    }
    const resize = new ResizeObserver(render)
    resize.observe(surface)
    const onMotionChange = () => {
      surface.dataset.shaderStatus = motionStatus()
      render()
    }
    const onVisibility = () => {
      if (ambientResting()) window.cancelAnimationFrame(animationFrame)
      else render()
    }
    const offAmbient = onAmbientChange(onVisibility)
    const onContextLost = (event: Event) => {
      event.preventDefault()
      window.cancelAnimationFrame(animationFrame)
      surface.dataset.shaderStatus = 'fallback'
    }
    const onContextRestored = () => setGeneration(value => value + 1)
    canvas.addEventListener('webglcontextlost', onContextLost)
    canvas.addEventListener('webglcontextrestored', onContextRestored)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('blur', onPointerLeave)
    reducedMotion.addEventListener('change', onMotionChange)
    render()

    return () => {
      disposed = true
      window.cancelAnimationFrame(animationFrame)
      resize.disconnect()
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('blur', onPointerLeave)
      reducedMotion.removeEventListener('change', onMotionChange)
      offAmbient()
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    }
  }, [variant,generation,enabled,prefs.shaderIntensity,prefs.shaderStyle,source,prefs.shaderSpeed,prefs.shaderColor,prefs.shaderPointer,prefs.reducedMotion])

  return (
    <div ref={host} className="swarm-shader" data-shader-style={prefs.shaderStyle} data-shader-blend={isReactiveShader(prefs.shaderStyle) ? 'screen' : undefined} data-splash-shader={variant === 'splash' ? '' : undefined} data-chrome-shader={variant === 'chrome' ? '' : undefined} data-shader-enabled={enabled && prefs.shaderIntensity > 0 ? 'true' : 'false'} data-shader-status="loading" aria-hidden="true">
      <canvas data-shader-frame="0" />
    </div>
  )
}
