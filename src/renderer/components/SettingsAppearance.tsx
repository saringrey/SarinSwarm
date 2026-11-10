import { useEffect, useState, type ReactNode } from 'react'
import { HStack, Selector, Slider, Switch, Text, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import Segments from './Segments'
import ShaderEditor from './ShaderEditor'
import SplashShader from './SplashShader'
import { shaderStyles } from '../lib/live-shaders'
import { Icons } from '../lib/icons'
import { preferenceDefaults, previewPreferences, type Preferences } from '../lib/preferences'
import { saveBody, readSetting, saveSetting, type ThemeId } from '../lib/storage'
import { applyBody } from '../lib/theme'
import { normalizePane, paneDefaults, paneLooks, type PaneAppearance } from '../lib/pane-appearance'
const { RotateCcw } = Icons

type Palette = Pick<Preferences, 'backgroundColor' | 'surfaceColor' | 'accentColor' | 'shaderColor' | 'textColor' | 'inkColor'>

/** Presets write the colours the workspace actually renders with; each accent matches its body theme's --accent. */
const palettes: { id: string; name: string; body: ThemeId; colors: Palette }[] = [
  { id: 'forest', name: 'Forest', body: 'chrome', colors: { backgroundColor: '#050907', surfaceColor: '#0c1410', accentColor: '#4f9567', shaderColor: '#77b68f', textColor: '#f1f3f9', inkColor: '#d0e0b2' } },
  { id: 'chrome', name: 'Black Chrome', body: 'chrome', colors: { backgroundColor: '#060708', surfaceColor: '#111316', accentColor: '#d7dee2', shaderColor: '#8b949e', textColor: '#f2f4f7', inkColor: '#e6e9ee' } },
  { id: 'rec', name: 'Record Red', body: 'rec', colors: { backgroundColor: '#0a0505', surfaceColor: '#170b0b', accentColor: '#d9695f', shaderColor: '#ff8a80', textColor: '#f7eded', inkColor: '#f2c4c0' } },
  { id: 'tungsten', name: 'Tungsten', body: 'tungsten', colors: { backgroundColor: '#0b0805', surfaceColor: '#18120b', accentColor: '#d9a748', shaderColor: '#ffcf8a', textColor: '#f8f1e7', inkColor: '#f3d9b1' } },
  { id: 'cyanotype', name: 'Cyanotype', body: 'cyanotype', colors: { backgroundColor: '#040a12', surfaceColor: '#0a1626', accentColor: '#74aad6', shaderColor: '#7cc4ff', textColor: '#eef4fb', inkColor: '#bcdcff' } },
  { id: 'mono', name: 'Studio Mono', body: 'mono', colors: { backgroundColor: '#0a0a0a', surfaceColor: '#151515', accentColor: '#e8ecee', shaderColor: '#a3a3a3', textColor: '#f5f5f5', inkColor: '#d4d4d4' } }
]

const colorFields: { key: keyof Palette; label: string }[] = [
  { key: 'backgroundColor', label: 'Background' },
  { key: 'surfaceColor', label: 'Panels & menus' },
  { key: 'accentColor', label: 'Accent & focus' },
  { key: 'textColor', label: 'Text' },
  { key: 'inkColor', label: 'Brand ink' },
  { key: 'shaderColor', label: 'Shader tint' }
]

const tabs = ['Theme', 'Surfaces', 'Background', 'Motion', 'Experimental'] as const
type Tab = (typeof tabs)[number]

/** Each tab resets only what it shows. */
const tabKeys: Record<Tab, (keyof Preferences)[]> = {
  Theme: ['backgroundColor', 'surfaceColor', 'accentColor', 'shaderColor', 'textColor', 'inkColor', 'bodyFont'],
  Surfaces: ['borderContrast', 'radius', 'panelRadius', 'glassBlur', 'controlOpacity', 'terminalBrightness'],
  Background: ['splashNightMode', 'flowerEnabled', 'flowerOpacity', 'flowerGlow', 'flowerPointer', 'nowPlayingGlow', 'shaderEnabled', 'shaderStyle', 'shaderSource', 'shaderIntensity', 'shaderSpeed', 'shaderPointer'],
  'Motion': ['animationSpeed', 'launchIntro', 'launchSound', 'setupAnimation', 'splashRim', 'soundCues', 'screensaverMinutes'],
  Experimental: ['dithering', 'ditherStrength']
}

const percent = (value: number) => `${Math.round(value * 100)}%`

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <VStack data-appearance-group gap={2}>
    <Text data-appearance-heading>{title}</Text>
    <div className="appearance-grid">{children}</div>
  </VStack>
}

export default function SettingsAppearance({ prefs, patch, initialTab = 'Theme' }: { prefs: Preferences; patch: (value: Partial<Preferences>) => void; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab)
  // Leaving Appearance never strands a hover preview.
  useEffect(() => () => previewPreferences(null), [])
  const [pane, setPane] = useState<PaneAppearance>(() => normalizePane(readSetting('launchAppearance', paneDefaults)))

  function wearPalette(palette: (typeof palettes)[number]): void {
    patch(palette.colors)
    saveBody(palette.body)
    applyBody(palette.body)
    window.dispatchEvent(new Event('swarm:body'))
  }
  function updatePane(next: Partial<PaneAppearance>): void {
    const value = normalizePane({ ...pane, ...next })
    setPane(value)
    saveSetting('launchAppearance', value)
  }
  const slider = (label: string, key: keyof Preferences, min: number, max: number, step: number, format: (value: number) => string) =>
    <Slider valueDisplay="text" label={label} value={prefs[key] as number} min={min} max={max} step={step} formatValue={format} onChange={(value: number) => patch({ [key]: value })} />
  const toggle = (label: string, key: keyof Preferences, description?: string) =>
    <Switch label={label} description={description} value={prefs[key] as boolean} onChange={value => patch({ [key]: value })} />

  return <VStack data-appearance gap={4}>
    <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
      <Segments label="Appearance sections" options={tabs.map(item => ({ value: item, label: item }))} value={tab} onChange={setTab} />
      <Button label={`Reset ${tab.toLowerCase()}`} icon={<RotateCcw />} size="sm" variant="ghost" onClick={() => {
        patch(Object.fromEntries(tabKeys[tab].map(key => [key, preferenceDefaults[key]])) as Partial<Preferences>)
        if (tab === 'Surfaces') updatePane(paneDefaults)
      }} />
    </HStack>

    {tab === 'Theme' && <>
      <VStack data-appearance-group gap={2}>
        <Text data-appearance-heading>PRESETS</Text>
        <div className="appearance-presets">
          {palettes.map(palette => {
            const active = (Object.keys(palette.colors) as (keyof Palette)[]).every(key => prefs[key] === palette.colors[key])
            return <Button key={palette.id} data-palette={palette.id} label={palette.name} variant={active ? 'secondary' : 'ghost'} aria-pressed={active} onClick={() => wearPalette(palette)} onMouseEnter={() => previewPreferences(palette.colors)} onMouseLeave={() => previewPreferences(null)} onFocus={() => previewPreferences(palette.colors)} onBlur={() => previewPreferences(null)}>
              <span className="appearance-preset-swatches" aria-hidden="true">{[palette.colors.backgroundColor, palette.colors.surfaceColor, palette.colors.accentColor, palette.colors.inkColor].map((color, index) => <span key={index} style={{ background: color }} />)}</span>
              {palette.name}
            </Button>
          })}
        </div>
      </VStack>
      <Group title="COLORS">
        {colorFields.map(field => <label className="appearance-swatch" key={field.key}>
          <input type="color" aria-label={field.label} value={prefs[field.key]} onChange={event => patch({ [field.key]: event.currentTarget.value })} />
          <span>{field.label}</span><code>{prefs[field.key]}</code>
        </label>)}
      </Group>
      <Group title="TYPE">
        <Selector label="Interface font" value={prefs.bodyFont} options={[{ value: 'system', label: 'System' }, { value: 'rounded', label: 'Rounded' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Monospace' }]} onChange={value => patch({ bodyFont: value as Preferences['bodyFont'] })} />
      </Group>
      <Group title="STATUS COLORS">
        <Text type="supporting" color="secondary" style={{ gridColumn: '1 / -1', marginBottom: 'var(--spacing-2)' }}>
          Customize the color of agent status indicators in the sidebar.
        </Text>
        {(['working', 'idle', 'error', 'waiting', 'success'] as const).map(statusType => {
          const currentValue = prefs.statusColors?.[statusType] ?? preferenceDefaults.statusColors?.[statusType] ?? 'neutral'
          return (
            <Selector
              key={statusType}
              label={statusType.charAt(0).toUpperCase() + statusType.slice(1)}
              value={currentValue}
              options={[
                { value: 'neutral', label: 'Neutral' },
                { value: 'accent', label: 'Accent' },
                { value: 'success', label: 'Success' },
                { value: 'warning', label: 'Warning' },
                { value: 'error', label: 'Error' }
              ]}
              onChange={value => patch({ 
                statusColors: { 
                  ...preferenceDefaults.statusColors, 
                  ...prefs.statusColors, 
                  [statusType]: value as 'success' | 'warning' | 'error' | 'accent' | 'neutral' 
                } 
              })}
            />
          )
        })}
        <Button label="Reset status colors" size="sm" variant="ghost" onClick={() => patch({ statusColors: preferenceDefaults.statusColors })} style={{ gridColumn: '1 / -1', marginTop: 'var(--spacing-2)' }} />
      </Group>
    </>}

    {tab === 'Surfaces' && <>
      <Group title="SHAPE & GLASS">
        {slider('Border contrast', 'borderContrast', 0.06, 0.3, 0.01, percent)}
        {slider('Control corners', 'radius', 0, 16, 1, value => `${value}px`)}
        {slider('Panel corners', 'panelRadius', 0, 32, 1, value => `${value}px`)}
        {slider('Glass blur', 'glassBlur', 0, 40, 1, value => `${value}px`)}
        {slider('Control solidity', 'controlOpacity', 40, 100, 1, value => `${value}%`)}
        {slider('Terminal brightness', 'terminalBrightness', 0, 12, 1, value => String(value))}
      </Group>
      <Group title="NEW AGENT PANES">
        <VStack gap={1}>
          <Text type="supporting" color="secondary">Look</Text>
          <HStack gap={1}>{paneLooks.map(look => <button key={look.id} type="button" data-pane-look={look.id} aria-label={`${look.label} pane look`} title={look.label} aria-pressed={pane.accentColor === look.appearance.accentColor && pane.backgroundColor === look.appearance.backgroundColor} style={{ background: look.appearance.accentColor }} onClick={() => updatePane(look.appearance)} />)}</HStack>
        </VStack>
        <Switch label="Tint new panes" value={Boolean(pane.backgroundColor)} onChange={enabled => updatePane({ backgroundColor: enabled ? '#0b0c0f' : '' })} />
        {pane.backgroundColor && <label className="appearance-swatch"><input type="color" aria-label="Pane background color" value={pane.backgroundColor} onChange={event => updatePane({ backgroundColor: event.currentTarget.value })} /><span>Pane background</span><code>{pane.backgroundColor}</code></label>}
        {pane.backgroundColor && <Slider valueDisplay="text" label="Pane background strength" value={pane.backgroundOpacity} min={20} max={100} step={1} formatValue={value => `${value}%`} onChange={(value: number) => updatePane({ backgroundOpacity: value })} />}
        <label className="appearance-swatch"><input type="color" aria-label="Pane edge color" value={pane.accentColor} onChange={event => updatePane({ accent: 'custom', accentColor: event.currentTarget.value })} /><span>Pane edge</span><code>{pane.accentColor}</code></label>
        <label className="appearance-swatch"><input type="color" aria-label="Pane glow color" value={pane.glowColor || pane.accentColor} onChange={event => updatePane({ glowColor: event.currentTarget.value })} /><span>Pane glow</span><code>{pane.glowColor || pane.accentColor}</code></label>
        <Slider valueDisplay="text" label="Pane glow strength" value={pane.glow} min={0} max={48} step={1} formatValue={value => value ? `${value}px` : 'Off'} onChange={(value: number) => updatePane({ glow: value })} />
      </Group>
    </>}

    {tab === 'Background' && <>
      <Group title="BOTANICAL">
        {toggle('Show the flower', 'flowerEnabled', 'The dithered branch behind an empty workspace.')}
        {slider('Flower visibility', 'flowerOpacity', 0, 1, 0.02, percent)}
        {slider('Flower glow', 'flowerGlow', 0, 1, 0.05, percent)}
        {toggle('Glow follows the pointer', 'flowerPointer')}
        {toggle('Glow takes on album art colours', 'nowPlayingGlow', 'While the Spotify widget is connected.')}
      </Group>
      <Group title="LAUNCHER">
        {toggle('Night mode', 'splashNightMode', 'Moonlit valley and dark controls in the launcher and workspace.')}
      </Group>
      <Group title="SHADER">
        {toggle('Shader on chrome and launcher', 'shaderEnabled', 'Never paints over agent terminals.')}
        <Selector label="Shader field" value={prefs.shaderStyle} options={[...shaderStyles]} onChange={value => patch({ shaderStyle: value as Preferences['shaderStyle'] })} />
        {slider('Shader intensity', 'shaderIntensity', 0, 1, 0.05, percent)}
        {slider('Shader speed', 'shaderSpeed', 0, 2, 0.05, value => `${value.toFixed(2)}×`)}
        {toggle('Shader reacts to pointer', 'shaderPointer')}
        {prefs.shaderStyle !== 'custom' && <div data-shader-preview role="img" aria-label="Live shader preview"><SplashShader variant="preview" /></div>}
        {prefs.shaderStyle === 'custom' && <ShaderEditor key={prefs.shaderSource} source={prefs.shaderSource} onApply={shaderSource => patch({ shaderSource, shaderEnabled: true })} />}
        {prefs.shaderStyle === 'ghost' && <Text type="supporting" color="secondary">Silver mist pulses with the workspace visualizer when an audio source is active.</Text>}
      </Group>
    </>}

    {tab === 'Motion' && <>
      <Group title="MOTION">
        {slider('Animation speed', 'animationSpeed', 0, 2, 0.05, value => value ? `${value.toFixed(2)}×` : 'Off')}
        {toggle('Startup animation', 'launchIntro', 'A three-second boot sequence when the app opens.')}
        {toggle('Startup sound', 'launchSound', 'Soft blips and a chime during the boot sequence.')}
        {toggle('Launcher lettering motion', 'setupAnimation', 'Scrolling and orbiting wordmark on the launcher.')}
      </Group>
      <Group title="EFFECTS">
        {toggle('Launcher border beam', 'splashRim', 'A glowing beam travelling around the launcher.')}
        {toggle('Sound cues', 'soundCues', 'A soft chime when an agent finishes, needs you, or fails. Off mutes them.')}
        <Selector label="Screensaver" value={String(prefs.screensaverMinutes)} options={[{ value: '0', label: 'Off' }, { value: '2', label: 'After 2 minutes' }, { value: '5', label: 'After 5 minutes' }, { value: '10', label: 'After 10 minutes' }, { value: '30', label: 'After 30 minutes' }]} onChange={value => patch({ screensaverMinutes: Number(value) })} />
      </Group>
      <Text type="supporting" color="secondary">Reduced motion in Accessibility overrides everything here.</Text>
    </>}

    {tab === 'Experimental' && <>
      <Group title="DITHER">
        {toggle('Dithered surface texture', 'dithering', 'Static grain on the app shell; terminals stay clean.')}
        {slider('Texture strength', 'ditherStrength', 0, 0.3, 0.01, percent)}
      </Group>
    </>}
  </VStack>
}

