import { themeId, type CustomTheme, type ThemeId } from './storage'

/**
 * Themes live entirely in CSS custom properties, so anything that paints to a
 * canvas or to a terminal — which cannot read a cascade — needs a nudge when the
 * cascade changes. This is that nudge.
 */
const listeners = new Set<() => void>()

export function onThemeChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function emitThemeChange(): void {
  for (const listener of listeners) listener()
}

/** Custom-theme knobs, in the order they are written to <html>. */
const KNOWN = [
  '--accent', '--accent-2', '--accent-fg',
  '--edge', '--ink', '--indicator', '--radius-shell'
] as const

/** Astryx consumes the CSS preset tokens directly; no copied inline colors. */
export function applyBody(id: ThemeId): void {
  const root = document.documentElement
  applyCustomTheme(null)
  root.style.removeProperty('--color-accent')
  root.style.removeProperty('--color-on-accent')
  root.setAttribute('data-theme', themeId(id))
}

/**
 * Writes the custom body onto <html> as inline properties, which outrank the
 * `[data-theme]` blocks without needing !important. Passing null clears them so
 * the active preset takes back over. Every knob lands as a plain scalar token
 * that styles.css composes, so the contrast suite can resolve it by reading the
 * same values the browser does.
 */
export function applyCustomTheme(theme: CustomTheme | null): void {
  const root = document.documentElement
  for (const property of KNOWN) root.style.removeProperty(property)
  if (!theme) return
  root.style.setProperty('--accent', theme.accent)
  root.style.setProperty('--accent-2', theme.accent2)
  // Luminance decides whether the label on an accent needs to be light or dark.
  root.style.setProperty('--accent-fg', readableInk(theme.accent))
  root.style.setProperty('--edge', clamp(theme.edge, 0.02, 0.3).toFixed(3))
  root.style.setProperty('--ink', clamp(theme.ink, 0.6, 1.15).toFixed(3))
  root.style.setProperty('--indicator', clamp(theme.indicator, 0, 1).toFixed(3))
  root.style.setProperty('--radius-shell', `${Math.round(clamp(theme.radius, 0, 16))}px`)
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, Number.isFinite(value) ? value : low))
}

function channels(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  return [0, 2, 4].map(offset => parseInt(clean.slice(offset, offset + 2), 16) / 255) as [number, number, number]
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * Picks black or near-white label ink for an arbitrary user accent. The switch
 * sits where both inks give equal WCAG contrast (luminance ≈ 0.18), so the
 * chosen one always wins; a higher cut-off put light ink on mid-tone accents.
 */
export function readableInk(hex: string): string {
  return luminance(hex) > 0.18 ? '#0a0d0f' : '#f2f5f6'
}

/** Reads a resolved custom property off <html>, for renderers outside the cascade. */
export function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.querySelector('[data-astryx-theme]') ?? document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}
