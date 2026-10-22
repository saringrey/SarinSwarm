import { useEffect, useRef } from 'react'
import { usePreferences } from '../lib/preferences'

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
  } else {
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

export default function SplashShader({ variant = 'splash' }: { variant?: 'splash' | 'chrome' }) {
  const host = useRef<HTMLDivElement>(null)
  const prefs = usePreferences()

  useEffect(() => {
    if (!prefs.shaderEnabled || prefs.shaderIntensity <= 0) return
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
    const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource)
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
    const styleIndex = prefs.shaderStyle === 'grain' ? 1 : prefs.shaderStyle === 'contour' ? 2 : 0
    const cleanColor=prefs.shaderColor.replace('#','')
    const tintColor=[0,2,4].map(offset=>parseInt(cleanColor.slice(offset,offset+2),16)/255) as [number,number,number]
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    surface.dataset.shaderStatus = 'webgl2'

    let frameCount = 0
    let disposed = false
    let animationFrame = 0
    let targetX = 0.5, targetY = 0.5, currentX = 0.5, currentY = 0.5
    let targetActive = 0, currentActive = 0
    const draw = (time: number) => {
      if (disposed) return
      const bounds = canvas.getBoundingClientRect()
      const ratio = Math.min(window.devicePixelRatio || 1, variant === 'chrome' ? 1 : 1.35)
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
      gl.uniform1f(pointerActive, currentActive)
      gl.uniform1f(intensity,prefs.shaderIntensity)
      gl.uniform1f(speed,prefs.shaderSpeed)
      gl.uniform1f(style,styleIndex)
      gl.uniform3f(tint,...tintColor)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      frameCount += 1
      if (frameCount % 12 === 0) canvas.dataset.shaderFrame = String(frameCount)
      if (!motionOff && !document.hidden) animationFrame = window.requestAnimationFrame(draw)
    }
    const render = () => {
      window.cancelAnimationFrame(animationFrame)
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
      if (reducedMotion.matches || prefs.reducedMotion) render()
    }
    const onPointerLeave = () => {
      targetActive = 0
      surface.dataset.pointerActive = 'false'
      if (reducedMotion.matches || prefs.reducedMotion) render()
    }
    const resize = new ResizeObserver(render)
    resize.observe(surface)
    const onMotionChange = () => {
      surface.dataset.shaderStatus = reducedMotion.matches || prefs.reducedMotion ? 'reduced-motion' : 'webgl2'
      render()
    }
    const onVisibility = () => {
      if (document.hidden) window.cancelAnimationFrame(animationFrame)
      else render()
    }
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('blur', onPointerLeave)
    reducedMotion.addEventListener('change', onMotionChange)
    document.addEventListener('visibilitychange', onVisibility)
    render()

    return () => {
      disposed = true
      window.cancelAnimationFrame(animationFrame)
      resize.disconnect()
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('blur', onPointerLeave)
      reducedMotion.removeEventListener('change', onMotionChange)
      document.removeEventListener('visibilitychange', onVisibility)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    }
  }, [variant,prefs.shaderEnabled,prefs.shaderIntensity,prefs.shaderStyle,prefs.shaderSpeed,prefs.shaderColor,prefs.shaderPointer,prefs.reducedMotion])

  return (
    <div ref={host} className="swarm-shader" data-splash-shader={variant === 'splash' ? '' : undefined} data-chrome-shader={variant === 'chrome' ? '' : undefined} data-shader-enabled={prefs.shaderEnabled && prefs.shaderIntensity > 0 ? 'true' : 'false'} data-shader-status="loading" aria-hidden="true">
      <canvas data-shader-frame="0" />
    </div>
  )
}
