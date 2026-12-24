import { useSyncExternalStore } from 'react'
import { readSetting, saveSetting } from './storage'
import { defaultShaderSource, shaderSourceLimit, shaderStyles, type ShaderStyle } from './live-shaders'
import { presets, type AgentPreset } from './sessions'

export interface Preferences {
  density: 'comfortable' | 'compact'
  uiScale: number
  interfaceFontSize: number
  navigation: 'expanded' | 'icons'
  toolbarLabels: boolean
  spectrumExpanded: boolean
  audioDisplay: 'spectrum' | 'waveform'
  scratchpadVisible:boolean
  checklistVisible:boolean
  timerVisible:boolean
  spotifyVisible:boolean
  spotifyConnected:boolean
  iconAnimation: boolean
  reducedMotion: boolean
  effects: boolean
  borderContrast: number
  radius: number
  terminalBrightness: number
  backgroundColor: string
  surfaceColor: string
  accentColor: string
  shaderColor: string
  shaderEnabled: boolean
  shaderStyle: ShaderStyle
  shaderSource: string
  shaderIntensity: number
  shaderSpeed: number
  shaderPointer: boolean
  dithering: boolean
  ditherStrength: number
  animationSpeed: number
  fontFamily: 'system' | 'menlo' | 'consolas'
  fontSize: number
  lineHeight: number
  cursorStyle: 'bar' | 'block' | 'underline'
  cursorBlink: boolean
  scrollback: number
  defaultCount: number
  defaultHarness: AgentPreset
  defaultCommand: string
  startup: 'setup' | 'project'
  startupVersion: 1
  metricsVersion: 1
  paletteVersion: 1
  widgetsVersion: 1
  splashNightMode: boolean
  setupAnimation: boolean
  setupSpeed: number
  setupDetail: number
  /** How a new swarm's panes are laid out when it starts. */
  paneArrangement: 'balanced' | 'columns' | 'rows'
  textColor: string
  /** The sage lettering: wordmark, launcher controls, brand marks. */
  inkColor: string
  bodyFont: 'system' | 'rounded' | 'serif' | 'mono'
  /** Backdrop blur on glass controls and panels, in px. */
  glassBlur: number
  /** How solid controls are over the backdrop, 40–100%. */
  controlOpacity: number
  panelRadius: number
  flowerEnabled: boolean
  flowerOpacity: number
  flowerGlow: number
  flowerPointer: boolean
  launchIntro: boolean
  launchSound: boolean
  splashRim: boolean
  splashDither: boolean
  splashDitherStrength: number
  notifications: boolean
  /** Decoration holds still while Swarm is behind another app. */
  restWhenBehind: boolean
  menuBar: boolean
  /** Minutes of inactivity before the screensaver; 0 turns it off. */
  screensaverMinutes: number
  soundCues: boolean
  /** Tint the flower's glow from the album art Spotify is playing. */
  nowPlayingGlow: boolean
  /** Status dot color customization - maps status type to color variant */
  statusColors: Record<'working' | 'idle' | 'error' | 'waiting' | 'success', 'success' | 'warning' | 'error' | 'accent' | 'neutral'>
  /** Whether sidebar sections are collapsible by default */
  collapsibleSidebar: boolean
}
export const preferenceDefaults: Preferences = {
  uiScale: 0.95, interfaceFontSize: 13, navigation: 'expanded', toolbarLabels: false,
  spectrumExpanded: false, audioDisplay: 'spectrum', scratchpadVisible:false,checklistVisible:true,timerVisible:true,spotifyVisible:false,spotifyConnected:false, iconAnimation: false,
  density: 'compact', reducedMotion: false, effects: false, borderContrast: 0.08, radius: 6,
  terminalBrightness: 3, backgroundColor:'#050907',surfaceColor:'#0c1410',accentColor:'#4f9567',shaderColor:'#77b68f',
  shaderEnabled:true,shaderStyle:'spectral',shaderSource:defaultShaderSource,shaderIntensity:0.72,shaderSpeed:1,shaderPointer:true,dithering:false,ditherStrength:0.1,animationSpeed:1,
  fontFamily: 'system', fontSize: 13, lineHeight: 1.4,
  cursorStyle: 'bar', cursorBlink: true, scrollback: 5000,
  defaultCount: 4, defaultHarness: 'zsh', defaultCommand: '', startup: 'setup', startupVersion: 1, metricsVersion: 1, paletteVersion: 1, widgetsVersion: 1,
  splashNightMode: false,
  setupAnimation: true, setupSpeed: 1, setupDetail: 36,
  paneArrangement: 'balanced', textColor: '#f1f3f9', inkColor: '#d0e0b2', bodyFont: 'system',
  glassBlur: 18, controlOpacity: 88, panelRadius: 20,
  flowerEnabled: true, flowerOpacity: 0.62, flowerGlow: 0.5, flowerPointer: true,
  launchIntro: true, launchSound: true, splashRim: true, splashDither: true, splashDitherStrength: 0.45,
  notifications: true, restWhenBehind: true, menuBar: true, screensaverMinutes: 0, soundCues: false, nowPlayingGlow: true,
  statusColors: { working: 'accent', idle: 'neutral', error: 'error', waiting: 'warning', success: 'success' },
  collapsibleSidebar: true
}
const clamp = (v: unknown, fallback: number, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
const hex = (value: unknown, fallback: string) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback
/** The compact pass (v1 of the metrics) moved these defaults. A stored value
 *  still standing on its old default was never chosen by anyone — it is just
 *  what the app used to pick — so it follows the new default forward. Anything
 *  else is a deliberate tweak and survives untouched. The first save stamps
 *  `metricsVersion: 1` on the payload, so from then on every value is taken at
 *  face value even when it happens to equal an old default. */
const legacyMetrics = { uiScale: 1.1, interfaceFontSize: 14, density: 'comfortable', borderContrast: 0.12, radius: 8 } as const
export function normalizePreferences(value: unknown): Preferences {
  const saved = value && typeof value === 'object' ? value as Partial<Preferences> : {}
  // The right sidebar became project and usage only. Widgets that were merely on by default step
  // back once; Spotify stays if it was actually connected. Later choices are taken at face value.
  const stored = saved.widgetsVersion === 1 ? saved : { ...saved, scratchpadVisible: false, spectrumExpanded: false, spotifyVisible: saved.spotifyConnected === true }
  const p = stored.metricsVersion === 1 ? stored : {
    ...stored,
    uiScale: stored.uiScale === legacyMetrics.uiScale ? undefined : stored.uiScale,
    interfaceFontSize: stored.interfaceFontSize === legacyMetrics.interfaceFontSize ? undefined : stored.interfaceFontSize,
    density: stored.density === legacyMetrics.density ? undefined : stored.density,
    borderContrast: stored.borderContrast === legacyMetrics.borderContrast ? undefined : stored.borderContrast,
    radius: stored.radius === legacyMetrics.radius ? undefined : stored.radius
  }
  const d = preferenceDefaults
  // Advance the previous default palette once; preserve individually chosen colors.
  const palette = {backgroundColor:'#0b1718',surfaceColor:'#132b28',accentColor:'#c8eacb',shaderColor:'#9ddcf1'}
  const color = (key: keyof typeof palette) => hex(p[key], d[key]) === palette[key] && stored.paletteVersion !== 1 ? d[key] : hex(p[key], d[key])
  return {
    density: p.density === 'comfortable' || p.density === 'compact' ? p.density : d.density,
    uiScale: clamp(p.uiScale, d.uiScale, 0.9, 1.3),
    interfaceFontSize: Math.round(clamp(p.interfaceFontSize, d.interfaceFontSize, 11, 18)),
    navigation: p.navigation === 'icons' || p.navigation === 'expanded' ? p.navigation : d.navigation,
    toolbarLabels: typeof p.toolbarLabels === 'boolean' ? p.toolbarLabels : d.toolbarLabels,
    spectrumExpanded: typeof p.spectrumExpanded === 'boolean' ? p.spectrumExpanded : d.spectrumExpanded,
    audioDisplay: p.audioDisplay === 'waveform' ? 'waveform' : d.audioDisplay,
    ...Object.fromEntries(['scratchpadVisible','checklistVisible','timerVisible','spotifyVisible','spotifyConnected'].map(key=>[key,typeof p[key as keyof Preferences]==='boolean' ? p[key as keyof Preferences]:d[key as keyof Preferences]])) as Pick<Preferences,'scratchpadVisible'|'checklistVisible'|'timerVisible'|'spotifyVisible'|'spotifyConnected'>,
    iconAnimation: typeof p.iconAnimation === 'boolean' ? p.iconAnimation : d.iconAnimation,
    reducedMotion: typeof p.reducedMotion === 'boolean' ? p.reducedMotion : d.reducedMotion,
    effects: typeof p.effects === 'boolean' ? p.effects : d.effects,
    borderContrast: clamp(p.borderContrast, d.borderContrast, 0.06, 0.3),
    radius: Math.round(clamp(p.radius, d.radius, 0, 16)),
    terminalBrightness: Math.round(clamp(p.terminalBrightness, d.terminalBrightness, 0, 12)),
    backgroundColor:color('backgroundColor'),
    surfaceColor:color('surfaceColor'),
    accentColor:color('accentColor'),
    shaderColor:color('shaderColor'),
    shaderEnabled:typeof p.shaderEnabled==='boolean' ? p.shaderEnabled:d.shaderEnabled,
    shaderStyle:shaderStyles.some(style => style.value === p.shaderStyle) ? p.shaderStyle! : d.shaderStyle,
    shaderSource:typeof p.shaderSource === 'string' && p.shaderSource.trim() && p.shaderSource.length <= shaderSourceLimit ? p.shaderSource : d.shaderSource,
    shaderIntensity:clamp(p.shaderIntensity,d.shaderIntensity,0,1),
    shaderSpeed:clamp(p.shaderSpeed,d.shaderSpeed,0,2),
    shaderPointer:typeof p.shaderPointer==='boolean' ? p.shaderPointer:d.shaderPointer,
    dithering:typeof p.dithering==='boolean' ? p.dithering:d.dithering,
    ditherStrength:clamp(p.ditherStrength,d.ditherStrength,0,0.3),
    animationSpeed:clamp(p.animationSpeed,d.animationSpeed,0,2),
    fontFamily: p.fontFamily === 'menlo' || p.fontFamily === 'consolas' ? p.fontFamily : 'system',
    fontSize: Math.round(clamp(p.fontSize, d.fontSize, 10, 24)),
    lineHeight: clamp(p.lineHeight, d.lineHeight, 1, 2),
    cursorStyle: p.cursorStyle === 'block' || p.cursorStyle === 'underline' ? p.cursorStyle : 'bar',
    cursorBlink: typeof p.cursorBlink === 'boolean' ? p.cursorBlink : d.cursorBlink,
    scrollback: Math.round(clamp(p.scrollback, d.scrollback, 100, 50000)),
    defaultCount: Math.round(clamp(p.defaultCount, d.defaultCount, 1, 24)),
    defaultHarness: presets.some(x => x.id === p.defaultHarness) ? p.defaultHarness! : d.defaultHarness,
    defaultCommand: typeof p.defaultCommand === 'string' && !/[\r\n\x00-\x1f\x7f]/.test(p.defaultCommand) ? p.defaultCommand.slice(0,8192) : '',
    // Legacy builds persisted 'project' by default and hid setup forever.
    startup: p.startupVersion === 1 && p.startup === 'project' ? 'project' : 'setup',
    startupVersion: 1,
    metricsVersion: 1,
    paletteVersion: 1,
    widgetsVersion: 1,
    splashNightMode: p.splashNightMode === true,
    setupAnimation: typeof p.setupAnimation === 'boolean' ? p.setupAnimation : d.setupAnimation,
    setupSpeed: clamp(p.setupSpeed, d.setupSpeed, 0.25, 2),
    setupDetail: Math.round(clamp(p.setupDetail, d.setupDetail, 20, 52)),
    paneArrangement: p.paneArrangement === 'columns' || p.paneArrangement === 'rows' ? p.paneArrangement : d.paneArrangement,
    textColor: hex(p.textColor, d.textColor),
    inkColor: hex(p.inkColor, d.inkColor),
    bodyFont: p.bodyFont === 'rounded' || p.bodyFont === 'serif' || p.bodyFont === 'mono' ? p.bodyFont : d.bodyFont,
    glassBlur: Math.round(clamp(p.glassBlur, d.glassBlur, 0, 40)),
    controlOpacity: Math.round(clamp(p.controlOpacity, d.controlOpacity, 40, 100)),
    panelRadius: Math.round(clamp(p.panelRadius, d.panelRadius, 0, 32)),
    ...Object.fromEntries(['flowerEnabled','flowerPointer','launchIntro','launchSound','splashRim','splashDither','notifications','restWhenBehind','menuBar','soundCues','nowPlayingGlow'].map(key=>[key,typeof p[key as keyof Preferences]==='boolean' ? p[key as keyof Preferences]:d[key as keyof Preferences]])) as Pick<Preferences,'flowerEnabled'|'flowerPointer'|'launchIntro'|'launchSound'|'splashRim'|'splashDither'|'notifications'|'restWhenBehind'|'menuBar'|'soundCues'|'nowPlayingGlow'>,
    flowerOpacity: clamp(p.flowerOpacity, d.flowerOpacity, 0, 1),
    flowerGlow: clamp(p.flowerGlow, d.flowerGlow, 0, 1),
    splashDitherStrength: clamp(p.splashDitherStrength, d.splashDitherStrength, 0, 1),
    screensaverMinutes: Math.round(clamp(p.screensaverMinutes, d.screensaverMinutes, 0, 120)),
    statusColors: typeof p.statusColors === 'object' && p.statusColors !== null ? { ...d.statusColors, ...p.statusColors } : d.statusColors,
    collapsibleSidebar: typeof p.collapsibleSidebar === 'boolean' ? p.collapsibleSidebar : d.collapsibleSidebar
  }
}
let saved = normalizePreferences(readSetting('preferences', null))
/** A hover preview laid over the saved preferences. Never written to storage. */
let preview: Partial<Preferences> | null = null
let snapshot = saved
const listeners = new Set<() => void>()
export function getPreferences(): Preferences { return snapshot }
export function subscribePreferences(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } }
export function setPreferences(patch: Partial<Preferences>): void {
  saved = normalizePreferences({ ...saved, ...patch })
  saveSetting('preferences', saved)
  preview = null
  snapshot = saved
  listeners.forEach(fn => fn())
}
/** Shows `patch` without saving it; null restores the saved preferences. */
export function previewPreferences(patch: Partial<Preferences> | null): void {
  if (patch === preview) return
  preview = patch
  snapshot = patch ? normalizePreferences({ ...saved, ...patch }) : saved
  listeners.forEach(fn => fn())
}
export function usePreferences(): Preferences { return useSyncExternalStore(subscribePreferences, getPreferences) }

/**
 * Night mode swaps the user's day palette for a moonlit one everywhere colour is
 * read straight from preferences: the theme tokens, the header shader and the
 * ASCII botanicals. Their saved day colours are left untouched.
 */
export function nightPalette(preferences: Preferences): Preferences {
  if (!preferences.splashNightMode) return preferences
  return {
    ...preferences,
    backgroundColor: '#080710',
    surfaceColor: '#12101c',
    accentColor: '#b4a5ed',
    shaderColor: '#8f86d6',
    textColor: '#f1efff',
    inkColor: '#dfd6ff'
  }
}
let themedSource: Preferences | undefined
let themed: Preferences | undefined
const getThemedPreferences = () => {
  const current = getPreferences()
  if (current !== themedSource) { themedSource = current; themed = nightPalette(current) }
  return themed!
}
/** Preferences as they should be painted, with night mode's palette applied. */
export function useThemedPreferences(): Preferences { return useSyncExternalStore(subscribePreferences, getThemedPreferences) }
const motionQuery = '(prefers-reduced-motion: reduce)'
const subscribeSystemMotion = (notify: () => void) => {
  const media = window.matchMedia(motionQuery)
  media.addEventListener('change', notify)
  return () => media.removeEventListener('change', notify)
}
export function useSystemReducedMotion(): boolean {
  return useSyncExternalStore(subscribeSystemMotion, () => window.matchMedia(motionQuery).matches, () => false)
}
export const bodyFonts: Record<Preferences['bodyFont'], { family: string; fallbacks: string }> = {
  system: { family: '-apple-system', fallbacks: 'BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif' },
  rounded: { family: 'ui-rounded', fallbacks: '"SF Pro Rounded", -apple-system, system-ui, sans-serif' },
  serif: { family: 'ui-serif', fallbacks: '"New York", Georgia, serif' },
  mono: { family: 'ui-monospace', fallbacks: '"SF Mono", Menlo, monospace' }
}
export const terminalFonts = {
  system: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace',
  menlo: 'Menlo, monospace', consolas: 'Consolas, monospace'
}
