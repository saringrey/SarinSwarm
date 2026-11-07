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
      /* The brand lockup is the one non-indicator glow, and it is deliberate:
         the wordmark is etched into the panel rather than lit from within, so
         a soft halo marks it as a mark. It carries no state — nothing reads
         meaning off it — so it is scoped to that one selector instead of being
         folded into the indicator family. */
      /\[data-brand-lockup\] \[data-masthead\]/,
      /* The launcher and boot screen are a brand moment, not chrome: their light-green
         glow is the requested SarinSwarm look and carries no state. */
      /\[data-launch-screen\] \[data-setup-surface\]/,
      /\[data-launch-intro/,
    ]

    const failures: string[] = []
    for (const rule of rules) {
      const parts = rule.split('{')
      if (parts.length < 2) continue
      const selector = parts[0].trim()
      const body = parts[1].trim()

      const hasGlowShadow = [...body.matchAll(/(box-shadow|text-shadow|filter):\s*([^;]+)/g)].some(([,property,value])=>{
        if(!/(color-mix|--indicator|--ok|--warn|--danger|--accent)/.test(value)) return false
        // A zero-blur focus ring indicates selection; it is not a glow.
        const blurs=[...value.matchAll(/(?:^|,\s*)(?:inset\s+)?-?[\d.]+(?:px)?\s+-?[\d.]+(?:px)?\s+([\d.]+)(?:px)?\s/g)].map(match=>Number(match[1]))
        if(property!=='filter' && blurs.length && blurs.every(blur=>blur===0)) return false
        return true
      })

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
