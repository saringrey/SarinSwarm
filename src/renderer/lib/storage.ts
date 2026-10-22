export function readSetting<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(`swarm.v1.${key}`); return raw ? JSON.parse(raw) as T : fallback } catch { return fallback }
}
export function saveSetting(key: string, value: unknown): void {
  localStorage.setItem(`swarm.v1.${key}`, JSON.stringify(value))
}

/** Picker metadata only; styles.css owns the preset colors. */
export const themes = [
  { id: 'chrome', name: 'Black Chrome' },
  { id: 'rec', name: 'Record Red' },
  { id: 'tungsten', name: 'Tungsten' },
  { id: 'cyanotype', name: 'Cyanotype' },
  { id: 'mono', name: 'Studio Mono' }
] as const
export type ThemeId = typeof themes[number]['id'] | 'custom'
export const themeId = (id: string): ThemeId => themes.find(theme => theme.id === id)?.id ?? themes[0].id

export function readBody(): ThemeId {
  return themeId(readSetting<string>('body', themes[0].id))
}
export function saveBody(id: ThemeId): void { saveSetting('body', themeId(id)) }

/**
 * Every knob the custom body exposes. These are camera-body controls, not glass
 * controls: there is no blur or saturation any more, because the panels are
 * opaque. Sliders are 0–1 unless noted.
 */
export interface CustomTheme {
  accent: string
  accent2: string
  /** Edge contrast, 0.02–0.3. How visible every rule on the chassis is. */
  edge: number
  /** Ink contrast, 0.6–1.15. How hard the silkscreen reads against the panels. */
  ink: number
  /** Indicator bleed, 0–1. How far the record lamp and lit controls throw light. */
  indicator: number
  /** Shell corner radius, in pixels. */
  radius: number
  /** Terminal well lightness, 0 = black, 1 = pale. */
  well: number
}

export const customThemeDefaults: CustomTheme = {
  accent: '#d7dee2',
  accent2: '#93a4ad',
  edge: 0.09,
  ink: 1,
  indicator: 0.5,
  radius: 9,
  well: 0.06
}

const HEX = /^#[0-9a-f]{6}$/i
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const number = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback

/** Coerces anything read from localStorage into a usable theme, field by field. */
export function readCustomTheme(): CustomTheme {
  const saved = readSetting<Partial<CustomTheme>>('customTheme', {})
  return {
    accent: typeof saved.accent === 'string' && HEX.test(saved.accent) ? saved.accent : customThemeDefaults.accent,
    accent2: typeof saved.accent2 === 'string' && HEX.test(saved.accent2) ? saved.accent2 : customThemeDefaults.accent2,
    edge: number(saved.edge, customThemeDefaults.edge, 0.02, 0.3),    ink: number(saved.ink, customThemeDefaults.ink, 0.6, 1.15),
    indicator: number(saved.indicator, customThemeDefaults.indicator, 0, 1),
    radius: number(saved.radius, customThemeDefaults.radius, 0, 16),
    well: number(saved.well, customThemeDefaults.well, 0, 0.35)
  }
}
