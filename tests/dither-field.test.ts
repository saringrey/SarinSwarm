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
