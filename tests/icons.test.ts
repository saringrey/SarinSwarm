import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = 'src/renderer'
const ICON_MODULE = 'lib/icons.tsx'

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(entry => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx?$/.test(path) ? [path] : []
  })
}

describe('icon module', () => {
  /* The icon set was consolidated here so the chassis has one place to change a
     glyph's size, weight, or name. That only holds if nothing bypasses it: a
     component that imports lucide-react directly silently renders at lucide's
     own 24px/stroke-2 default, which is exactly the inconsistency this module
     exists to remove. */
  it('is the only module that reaches for lucide-react', () => {
    const bypass = sources(ROOT)
      .filter(path => path !== join(ROOT, ICON_MODULE))
      .filter(path => readFileSync(path,'utf8').includes('lucide-react'))
    expect(bypass).toEqual([])
  })

  it('exports every icon the renderer destructures', () => {
    const icons = readFileSync(join(ROOT, ICON_MODULE),'utf8')
    const exported = new Set([...icons.matchAll(/^ {2}(\w+): glyph\(/gm)].map(match => match[1]))
    expect(exported.size).toBeGreaterThan(0)
    const missing = sources(ROOT)
      .flatMap(path => [...readFileSync(path,'utf8').matchAll(/const\s*\{([^}]+)\}\s*=\s*Icons/g)])
      .flatMap(match => match[1].split(',').map(name => name.trim()).filter(Boolean))
      .filter(name => !exported.has(name))
    expect([...new Set(missing)]).toEqual([])
  })

  /* The stroke weight has one home: the glyph factory and the stylesheet token
     must both come from ICON_STROKE, or an overridden icon and a wrapped one
     can quietly disagree. */
  it('feeds the stylesheet stroke from the same constant as the glyphs', () => {
    const theme = readFileSync('src/renderer/swarm-theme.ts', 'utf8')
    expect(readFileSync(join(ROOT, ICON_MODULE), 'utf8')).toMatch(/export const ICON_STROKE = [\d.]+/)
    expect(theme).toContain('ICON_STROKE')
    expect(theme).not.toMatch(/'--swarm-icon-stroke':\s*'/)
  })

  /* One response recipe, keyed on the wrapper's hook: a second hover transform
     anywhere in the stylesheet is the drift this design removes. */
  it('defines one icon response, keyed on the wrapper hook', () => {
    const icons = readFileSync(join(ROOT, ICON_MODULE), 'utf8')
    expect(icons).toContain('data-swarm-glyph')
    expect(icons).toContain('data-icon-reduced')
    const css = readFileSync(join(ROOT, 'styles.css'), 'utf8')
    expect(css.match(/rotate\(-6deg\)/g)).toHaveLength(1)
    expect(css).not.toContain('svg.lucide')
  })
})