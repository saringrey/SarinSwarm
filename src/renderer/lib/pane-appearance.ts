import { useEffect, useState } from 'react'
import type { DockviewPanelApi } from 'dockview-react'
import { readSetting, saveSetting } from './storage'
import { useWorkspace } from './workspace'

export const paneWallpapers = [
  { value: 'none', label: 'Solid color' },
  { value: 'stars', label: 'Starscape' },
  { value: 'aurora', label: 'Polar Aurora' },
  { value: 'sunset', label: 'Sunset Valley' },
  { value: 'grid', label: 'Moonlit Grid' },
  { value: 'fog', label: 'Violet Fog' }
] as const
type PaneWallpaper = typeof paneWallpapers[number]['value']

export type PaneAccent = 'neutral' | 'success' | 'warning' | 'info' | 'custom'
export interface PaneAppearance {
  title: string
  accent: PaneAccent
  accentColor: string
  backgroundColor: string
  backgroundOpacity: number
  wallpaper: PaneWallpaper
  wallpaperStrength: number
  glow: number
  glowColor: string
  fontSize: number | null
  fontFamily: 'inherit' | 'system' | 'menlo' | 'consolas'
  lineHeight: number | null
  cursorStyle: 'bar' | 'block' | 'underline' | null
  cursorBlink: boolean | null
  scrollback: number | null
  padding: 'tight' | 'normal' | 'roomy'
  collapsed: boolean
}

type PaneLookValues = Pick<PaneAppearance, 'accent' | 'accentColor' | 'backgroundColor' | 'backgroundOpacity' | 'glow' | 'glowColor'>
export interface PaneLook { id: string; label: string; appearance: PaneLookValues }

export const paneDefaults: PaneAppearance = {
  title: '', accent: 'neutral', accentColor: '#d8d8d8', backgroundColor: '',
  backgroundOpacity: 100, wallpaper: 'none', wallpaperStrength: 100, glow: 0, glowColor: '', fontSize: null,
  fontFamily: 'inherit', lineHeight: null, cursorStyle: null,
  cursorBlink: null, scrollback: null, padding: 'normal', collapsed: false
}

export const paneLooks: readonly PaneLook[] = [
  { id: 'mono', label: 'Mono', appearance: { accent: 'neutral', accentColor: '#d8d8d8', backgroundColor: '#0b0c0f', backgroundOpacity: 90, glow: 8, glowColor: '#cfd5da' } },
  { id: 'ice', label: 'Ice', appearance: { accent: 'custom', accentColor: '#9cecff', backgroundColor: '#08151c', backgroundOpacity: 94, glow: 18, glowColor: '#58dfff' } },
  { id: 'ember', label: 'Ember', appearance: { accent: 'custom', accentColor: '#ffb07a', backgroundColor: '#1a0e0a', backgroundOpacity: 94, glow: 20, glowColor: '#ff7545' } },
  { id: 'moss', label: 'Moss', appearance: { accent: 'custom', accentColor: '#a9d99d', backgroundColor: '#0c160e', backgroundOpacity: 92, glow: 16, glowColor: '#70d486' } },
  { id: 'violet', label: 'Violet', appearance: { accent: 'custom', accentColor: '#c5a8ff', backgroundColor: '#120e1c', backgroundOpacity: 94, glow: 18, glowColor: '#a985ff' } }
]

const hexColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
const clamp = (value: unknown, min: number, max: number): number | null => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : null

export function normalizePane(raw: unknown): PaneAppearance {
  const p = raw && typeof raw === 'object' ? raw as Partial<PaneAppearance> : {}
  const accent: PaneAccent = ['success', 'warning', 'info', 'custom'].includes(p.accent ?? '') ? p.accent! : 'neutral'
  const size = clamp(p.fontSize, 10, 24), line = clamp(p.lineHeight, 1, 2), scroll = clamp(p.scrollback, 100, 50000)
  return {
    title: typeof p.title === 'string' ? p.title.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 60) : '',
    accent,
    accentColor: hexColor(p.accentColor) ? p.accentColor : paneDefaults.accentColor,
    backgroundColor: hexColor(p.backgroundColor) ? p.backgroundColor : '',
    backgroundOpacity: Math.round(clamp(p.backgroundOpacity, 20, 100) ?? paneDefaults.backgroundOpacity),
    wallpaper: paneWallpapers.find(option => option.value === p.wallpaper)?.value ?? paneDefaults.wallpaper,
    wallpaperStrength: Math.round(clamp(p.wallpaperStrength, 0, 100) ?? paneDefaults.wallpaperStrength),
    glow: Math.round(clamp(p.glow, 0, 48) ?? paneDefaults.glow),
    glowColor: hexColor(p.glowColor) ? p.glowColor : '',
    fontSize: size === null ? null : Math.round(size),
    fontFamily: ['system', 'menlo', 'consolas'].includes(p.fontFamily ?? '') ? p.fontFamily! : 'inherit',
    lineHeight: line === null ? null : Math.round(line * 10) / 10,
    cursorStyle: ['bar', 'block', 'underline'].includes(p.cursorStyle ?? '') ? p.cursorStyle! : null,
    cursorBlink: typeof p.cursorBlink === 'boolean' ? p.cursorBlink : null,
    scrollback: scroll === null ? null : Math.round(scroll),
    padding: p.padding === 'tight' || p.padding === 'roomy' ? p.padding : 'normal',
    collapsed: typeof p.collapsed === 'boolean' ? p.collapsed : false
  }
}

function blendHex(foreground: string, background: string, opacity: number): string {
  const front = foreground.slice(1), back = background.slice(1)
  const channels = [0, 2, 4].map(index => Math.round(parseInt(front.slice(index, index + 2), 16) * opacity + parseInt(back.slice(index, index + 2), 16) * (1 - opacity)))
  return `#${channels.map(channel => channel.toString(16).padStart(2, '0')).join('')}`
}

export const paneBackground = (appearance: PaneAppearance): string =>
  appearance.backgroundColor ? blendHex(appearance.backgroundColor, '#060606', appearance.backgroundOpacity / 100) : ''
/** Relative luminance of a `#rrggbb` colour, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  return [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0)
}
/**
 * Whether the pane's own background should show through what the pane holds. A full-screen agent
 * or a mirrored app paints its own dark background over the pane; screened onto the pane instead,
 * its dark areas let the wallpaper or tint through and its text stays bright. That only reads on a
 * dark background, so a light tint keeps the plain, opaque treatment.
 */
export const paneShowsThrough = (appearance: PaneAppearance): boolean =>
  appearance.wallpaper !== 'none' || (Boolean(appearance.backgroundColor) && luminance(paneBackground(appearance)) <= 0.48)
export const paneAccent = (appearance: PaneAppearance) => appearance.accent === 'custom' ? appearance.accentColor : appearance.accent === 'neutral' ? 'var(--color-border)' : `var(--color-${appearance.accent})`
export const paneGlow = (appearance: PaneAppearance) => appearance.glowColor || paneAccent(appearance)

export function usePaneAppearance(api: DockviewPanelApi, initial: unknown) {
  const { directory, notify } = useWorkspace()
  const key = `paneAppearance.${directory || 'scratch'}.${api.id}`
  const [appearance, setAppearance] = useState(() => normalizePane(readSetting(key, initial)))
  const [customizing, setCustomizing] = useState(false)
  useEffect(() => {
    const open = (event: Event) => { if ((event as CustomEvent).detail === api.id) setCustomizing(true) }
    window.addEventListener('swarm:customize', open)
    return () => window.removeEventListener('swarm:customize', open)
  }, [api.id])
  function patch(value: Partial<PaneAppearance>): void {
    const next = normalizePane({ ...appearance, ...value })
    try { saveSetting(key, next); setAppearance(next); api.updateParameters({ ...api.getParameters(), appearance: next }) }
    catch (error) { notify(`Pane settings could not be saved: ${String(error)}`, 'error') }
  }
  return { appearance, patch, customizing, setCustomizing }
}
