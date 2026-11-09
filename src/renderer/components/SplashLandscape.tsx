import { useEffect, useRef, useState } from 'react'
import { StackItem } from '@astryxdesign/core'
import valley from '../assets/forest-valley.webp'
import { usePreferences } from '../lib/preferences'

export function splashGlassOpacity(luminance: number): number {
  return .04 + Math.min(1, Math.max(0, Number.isFinite(luminance) ? luminance : .5)) * .14
}

const vertexSource = `
attribute vec2 position;
varying vec2 uv;
void main() {
  uv = vec2(position.x, -position.y) * .5 + .5;
  gl_Position = vec4(position, 0., 1.);
}`

// shortcut: this is a living matte painting; use a 3D scene if the camera needs to travel through the valley.
const fragmentSource = `
precision highp float;
varying vec2 uv;
uniform sampler2D landscape;
uniform vec2 cover;
uniform float time;
uniform vec2 pixel;
uniform vec2 pointer;
uniform float stir;
uniform float night;
float random(float seed) { return fract(sin(seed * 127.1) * 43758.5453); }
vec3 grass(vec3 color, vec2 point, float density, float height, float seed) {
  float cell = floor(point.x * density);
  for (int i = -1; i <= 1; i++) {
    float id = cell + float(i);
    float variation = random(id + seed);
    float root = (id + .2 + variation * .6) / density;
    float base = 1.01 + random(id + seed + 31.) * .035;
    float bladeHeight = height * (.45 + variation * .55);
    float along = (base - point.y) / bladeHeight;
    float tip = clamp(along, 0., 1.);
    float gust = sin(time * .7 - root * 7.) * .35 + sin(time * 1.8 + root * 14.) * .65;
    float bend = (.25 * sin(id * 2.3) + .55 * gust) / density * tip * tip;
    float width = (.0005 + variation * .001) * (1. - tip);
    float distance = abs(point.x - root - bend);
    float blade = (1. - smoothstep(width, width + pixel.x, distance)) * step(0., along) * (1. - step(1., along));
    vec3 leaf = mix(vec3(.075, .13, .025), vec3(.30, .40, .10), tip);
    leaf += vec3(.14, .12, .035) * variation * tip;
    color = mix(color, leaf, blade * .9);
  }
  return color;
}
void main() {
  float breath = .5 - .5 * cos(time * .16);
  vec2 p = (uv - .5) * cover * (.975 - breath * .025) + .5;
  p.x += sin(time * .11) * .006;
  p.y += cos(time * .09) * .003;
  vec3 original = texture2D(landscape, p).rgb;
  float sky = 1. - smoothstep(.24, .34, p.y);
  p.x += sin(time * .08) * .006 * sky;
  float water = smoothstep(.51, .55, p.y) * (1. - smoothstep(.73, .79, p.y));
  water *= smoothstep(.025, .11, original.b - original.r);
  water *= smoothstep(.005, .07, original.b - original.g);
  float wave = sin(p.y * 490. + time * 1.5 + sin(p.x * 46. - time * .6));
  p.x += water * .0009 * sin(p.y * 320. + time * 1.2);
  p.y += water * .00065 * wave;
  float meadow = smoothstep(.74, 1., p.y);
  meadow *= smoothstep(.005, .06, original.g - original.r);
  // A slow gust rolls across the meadow; blades higher in the frame (their tips) move most.
  float gustEnvelope = .55 + .45 * sin(time * .35 - p.x * 3.);
  float wind = sin(p.x * 18. - time * 1.05) * .6 + sin(p.x * 41. + p.y * 23. - time * 1.6) * .4;
  float sway = meadow * (1.15 - smoothstep(.8, 1., p.y) * .6);
  p.x += sway * .011 * wind * gustEnvelope;
  p.y += sway * .0016 * sin(p.x * 30. + time * 1.05);
  vec3 color = texture2D(landscape, p).rgb;
  vec3 neighbours = (texture2D(landscape, p + vec2(pixel.x, 0.)).rgb
    + texture2D(landscape, p - vec2(pixel.x, 0.)).rgb
    + texture2D(landscape, p + vec2(0., pixel.y)).rgb
    + texture2D(landscape, p - vec2(0., pixel.y)).rgb) * .25;
  color = clamp(color + (color - neighbours) * .35, 0., 1.);
  color = mix(vec3(dot(color, vec3(.2126, .7152, .0722))), color, 1.06);
  color = (color - .5) * 1.035 + .5;
  float glimmer = pow(max(0., sin(p.x * 610. + sin(p.y * 380.) * 3. + time)), 24.);
  color += water * glimmer * (.026 + .022 * wave) * vec3(1., .94, .72);
  vec2 lean = (pointer - .5) * vec2(.42, .3);
  float sunlight = exp(-length((uv - vec2(.16, .12) - lean) * vec2(1., 1.3)) * 5.) * (1.15 + stir * .6);
  color += sunlight * vec3(.13, .095, .04) * (.85 + .15 * sin(time * .22));
  if (uv.y > .87) {
    color = grass(color, uv, 145., .07, 13.);
    color = grass(color, uv, 85., .12, 59.);
  }
  vec2 fromSun = uv - vec2(-.12, -.18) - lean * 1.4;
  float angle = atan(fromSun.x, fromSun.y);
  float opening = max(pow(max(0., sin(time * .22 - .5)), 4.), .5 + stir * .5);
  float shafts = pow(max(0., sin(angle * 17. + sin(time * .12) * .6 + (pointer.x - .5) * 2.4 + (pointer.y - .5) * 1.2)), 26.);
  float rays = shafts * opening * smoothstep(.02, .3, uv.y) * exp(-length(fromSun) * .8);
  if (night > .5) {
    float value = clamp(dot(color, vec3(.2126, .7152, .0722)), 0., 1.) * 4.;
    vec3 midnight = vec3(.009, .010, .025);
    vec3 deepBlue = vec3(.028, .031, .075);
    vec3 indigo = vec3(.085, .075, .16);
    vec3 twilight = vec3(.20, .146, .29);
    vec3 moonlight = vec3(.43, .37, .57);
    color = mix(midnight, deepBlue, clamp(value, 0., 1.))
      + (indigo - deepBlue) * clamp(value - 1., 0., 1.)
      + (twilight - indigo) * clamp(value - 2., 0., 1.)
      + (moonlight - twilight) * clamp(value - 3., 0., 1.);
    color += vec3(.56, .57, .87) * rays * .36;
  } else {
    color += vec3(1., .9, .62) * rays * .62;
  }
  gl_FragColor = vec4(color, 1.);
}`

export default function SplashLandscape({ night = false }: { night?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { reducedMotion, setupAnimation, setupSpeed } = usePreferences()
  const [systemReduced, setSystemReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [status, setStatus] = useState('loading')
  const [generation, setGeneration] = useState(0)
  const still = reducedMotion || systemReduced || !setupAnimation || setupSpeed === 0

  useEffect(() => {
    if (night) return
    const scene = canvasRef.current?.parentElement
    const launch = scene?.closest<HTMLElement>('[data-launch-screen]')
    if (!scene || !launch) return
    const image = new Image()
    const sample = document.createElement('canvas')
    sample.width = sample.height = 24
    const context = sample.getContext('2d', { willReadFrequently: true })
    const measure = () => {
      const panel = launch.querySelector<HTMLElement>('[data-setup-surface]')
      if (!context || !panel || !image.naturalWidth) return
      const frame = scene.getBoundingClientRect(), glass = panel.getBoundingClientRect()
      if (!frame.width || !frame.height) return
      const scale = Math.max(frame.width / image.naturalWidth, frame.height / image.naturalHeight)
      const x = (glass.left - frame.left + (image.naturalWidth * scale - frame.width) / 2) / scale
      const y = (glass.top - frame.top + (image.naturalHeight * scale - frame.height) / 2) / scale
      context.drawImage(image, x, y, glass.width / scale, glass.height / scale, 0, 0, 24, 24)
      const pixels = context.getImageData(0, 0, 24, 24).data
      let luminance = 0
      for (let index = 0; index < pixels.length; index += 4) luminance += (pixels[index] * .2126 + pixels[index + 1] * .7152 + pixels[index + 2] * .0722) / 255
      // Brighter scenery gets a slightly deeper smoke so text stays legible; the hue always comes from the scene.
      launch.style.setProperty('--color-splash-panel', `rgb(0 0 0 / ${splashGlassOpacity(luminance / (24 * 24))})`)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(scene)
    image.onload = measure
    image.src = valley
    return () => { observer.disconnect(); image.onload = null; launch.style.removeProperty('--color-splash-panel') }
  }, [night])

  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setSystemReduced(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (still) return
    const canvas = canvasRef.current
    if (!canvas) return
    setStatus('loading')
    const gl = canvas.getContext('webgl', { alpha: false, depth: false, antialias: false, powerPreference: 'low-power' })
    if (!gl) { setStatus('fallback'); return }
    const vertex = gl.createShader(gl.VERTEX_SHADER)
    const fragment = gl.createShader(gl.FRAGMENT_SHADER)
    const program = gl.createProgram()
    const buffer = gl.createBuffer()
    const texture = gl.createTexture()
    const release = () => {
      gl.deleteShader(vertex)
      gl.deleteShader(fragment)
      gl.deleteProgram(program)
      gl.deleteBuffer(buffer)
      gl.deleteTexture(texture)
    }
    if (!vertex || !fragment || !program || !buffer || !texture) {
      release(); setStatus('fallback'); return
    }
    for (const [shader, source] of [[vertex, vertexSource], [fragment, fragmentSource]] as const) {
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        release(); setStatus('fallback'); return
      }
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      release(); setStatus('fallback'); return
    }
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.uniform1i(gl.getUniformLocation(program, 'landscape'), 0)
    gl.uniform1f(gl.getUniformLocation(program, 'night'), Number(night))
    const cover = gl.getUniformLocation(program, 'cover')
    const time = gl.getUniformLocation(program, 'time')
    const pixel = gl.getUniformLocation(program, 'pixel')
    const pointerAt = gl.getUniformLocation(program, 'pointer')
    const stirAt = gl.getUniformLocation(program, 'stir')
    // The sun leans toward the cursor and the rays brighten while it moves; both ease rather than snap.
    const target = { x: .3, y: .25 }, eased = { x: .3, y: .25 }
    let stir = 0
    const follow = (event: PointerEvent) => {
      const x = event.clientX / Math.max(1, innerWidth), y = event.clientY / Math.max(1, innerHeight)
      stir = Math.min(1, stir + Math.hypot(x - target.x, y - target.y) * 3)
      target.x = x; target.y = y
    }
    window.addEventListener('pointermove', follow)
    let frame = 0
    let elapsed = 0
    let previous = 0
    let disposed = false
    let ready = false
    const image = new Image()
    const draw = (now: number) => {
      if (disposed || !ready || document.hidden || gl.isContextLost()) return
      const editing = document.activeElement?.matches('input, textarea, [contenteditable="true"]')
      elapsed += previous ? Math.min(now - previous, 50) * .001 * setupSpeed * (editing ? .15 : 1) : 0
      previous = now
      const ratio = Math.min(devicePixelRatio || 1, night ? 1 : 2)
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio))
      const height = Math.max(1, Math.round(canvas.clientHeight * ratio))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width; canvas.height = height
        gl.viewport(0, 0, width, height)
      }
      const aspect = (width / height) / (image.naturalWidth / image.naturalHeight)
      gl.uniform2f(cover, Math.min(aspect, 1), Math.min(1 / aspect, 1))
      gl.uniform2f(pixel, 1 / width, 1 / height)
      gl.uniform1f(time, elapsed)
      eased.x += (target.x - eased.x) * .06; eased.y += (target.y - eased.y) * .06; stir *= .985
      gl.uniform2f(pointerAt, eased.x, eased.y)
      gl.uniform1f(stirAt, stir)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
      canvas.dataset.sceneFrame = String(Number(canvas.dataset.sceneFrame || 0) + 1)
      frame = requestAnimationFrame(draw)
    }
    const restart = () => {
      cancelAnimationFrame(frame)
      previous = 0
      if (!document.hidden) frame = requestAnimationFrame(draw)
    }
    image.onload = () => {
      if (disposed || gl.isContextLost()) return
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image)
      ready = true
      setStatus('animated')
      restart()
    }
    image.onerror = () => { if (!disposed) setStatus('fallback') }
    const lost = (event: Event) => {
      event.preventDefault()
      cancelAnimationFrame(frame)
      setStatus('fallback')
    }
    const restored = () => setGeneration(value => value + 1)
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    document.addEventListener('visibilitychange', restart)
    image.src = valley
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      image.onload = null
      image.onerror = null
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
      document.removeEventListener('visibilitychange', restart)
      window.removeEventListener('pointermove', follow)
      release()
    }
  }, [still, setupSpeed, generation, night])

  return (
    <StackItem data-splash-landscape data-landscape-light={night ? 'moon' : 'sun'} data-scene-state={still ? 'still' : status} aria-hidden="true">
      {night && <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
        <filter id="twilight-valley-grade" colorInterpolationFilters="sRGB">
          <feColorMatrix type="saturate" values="0" />
          <feComponentTransfer>
            <feFuncR type="table" tableValues=".009 .028 .085 .20 .43" />
            <feFuncG type="table" tableValues=".010 .031 .075 .146 .37" />
            <feFuncB type="table" tableValues=".025 .075 .16 .29 .57" />
          </feComponentTransfer>
        </filter>
      </svg>}
      <img src={valley} alt="" fetchPriority="high" draggable={false} />
      <canvas ref={canvasRef} data-scene-frame="0" />
    </StackItem>
  )
}
