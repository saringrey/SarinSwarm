import { useEffect, useId, useState } from 'react'
import { Dialog, VStack, HStack, StackItem, Text, TextInput, Selector, NumberInput, Switch } from '@astryxdesign/core'
import type { PaneAppearance } from '../lib/pane-appearance'
import { paneDefaults, paneLooks, paneWallpapers } from '../lib/pane-appearance'
import Button from './ui/code-button'
import PaneWallpaper from './PaneWallpaper'
import DialogHeader from './ui/dialog-header'

export default function PaneCustomization({ name, native, appearance, onChange, onSave, onClose }: { name: string; native?: boolean; appearance: PaneAppearance; onChange: (value: Partial<PaneAppearance>) => void; onSave: () => void; onClose: () => void }) {
  const id = useId().replace(/:/g, '')
  const [accentHex, setAccentHex] = useState(appearance.accentColor)
  const [backgroundHex, setBackgroundHex] = useState(appearance.backgroundColor || '#0b0c0f')
  const [glowHex, setGlowHex] = useState(appearance.glowColor || appearance.accentColor)
  const [showTerminalDetails, setShowTerminalDetails] = useState(false)
  const customTypography = appearance.fontSize !== null || appearance.fontFamily !== 'inherit' || appearance.lineHeight !== null
  const customScrollback = appearance.scrollback !== null
  useEffect(() => setAccentHex(appearance.accentColor), [appearance.accentColor])
  useEffect(() => setBackgroundHex(appearance.backgroundColor || '#0b0c0f'), [appearance.backgroundColor])
  useEffect(() => setGlowHex(appearance.glowColor || appearance.accentColor), [appearance.glowColor, appearance.accentColor])

  function setAccentColor(value: string): void {
    setAccentHex(value)
    if (/^#[0-9a-f]{6}$/i.test(value)) onChange({ accentColor: value, accent: 'custom' })
  }
  function setBackgroundColor(value: string): void {
    setBackgroundHex(value)
    if (/^#[0-9a-f]{6}$/i.test(value)) onChange({ backgroundColor: value })
  }
  function setGlowColor(value: string): void {
    setGlowHex(value)
    if (/^#[0-9a-f]{6}$/i.test(value)) onChange({ glowColor: value })
  }

  return <Dialog data-spring-dialog isOpen onOpenChange={open => { if (!open) onClose() }} aria-label={`${name} customization`} width="min(620px, calc(100vw - 24px))" maxHeight="calc(100dvh - 16px)" padding={0}>
    <VStack data-pane-customization height="min(680px, calc(100dvh - 16px))" gap={0} style={{ minHeight: 0, maxHeight: 'calc(100dvh - 16px)' }}>
      <DialogHeader title={native ? 'Window appearance' : 'Agent appearance'} subtitle={`${name} · Changes preview live`} closeLabel="Close customization" onClose={onClose} />

      <StackItem data-pane-customization-scroll size="fill" isScrollable style={{ minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>
        <VStack padding={4} gap={4}>
          <VStack gap={3} aria-label="Pane look">
            <HStack hAlign="between" vAlign="center"><Text type="label">LOOK</Text><Text type="supporting" color="secondary">Color and light are per pane</Text></HStack>
            <HStack gap={1.5} wrap="wrap">
              {paneLooks.map(look => (
                <Button key={look.id} data-pane-look={look.id} aria-pressed={appearance.accentColor === look.appearance.accentColor && appearance.backgroundColor === look.appearance.backgroundColor} label={look.label} size="sm" variant="secondary" onClick={() => onChange(look.appearance)}>
                  <span className="pane-look-swatch" aria-hidden="true" style={{ background: look.appearance.accentColor, boxShadow: `0 0 12px ${look.appearance.glowColor}` }} />{look.label}
                </Button>
              ))}
            </HStack>
            <TextInput label="Pane name" value={appearance.title} placeholder={name} onChange={title => onChange({ title: title.slice(0, 60) })} />
          </VStack>

          <VStack gap={3} aria-label="Pane colors">
            <Text type="label">EDGE & GLOW</Text>
            <Selector label="Pane edge" value={appearance.accent} options={[
              { value: 'neutral', label: 'Monochrome' },
              { value: 'success', label: 'Green' },
              { value: 'warning', label: 'Amber' },
              { value: 'info', label: 'Blue' },
              { value: 'custom', label: 'Custom' }
            ]} onChange={accent => onChange({ accent: accent as PaneAppearance['accent'] })} />
            {appearance.accent === 'custom' && <HStack gap={3} vAlign="end" wrap="wrap">
              <TextInput label="Accent hex" value={accentHex} placeholder="#d8d8d8" onChange={value => setAccentColor(value.slice(0, 7))} />
              <label className="pane-color-picker" htmlFor={`${id}-accent`}><span>Accent color</span><input id={`${id}-accent`} data-pane-color type="color" aria-label="Accent color picker" value={appearance.accentColor} onChange={event => setAccentColor(event.currentTarget.value)} /></label>
            </HStack>}
            <label className="pane-range" htmlFor={`${id}-glow`}><span>Glow strength · {appearance.glow ? `${appearance.glow}px` : 'Off'}</span><input id={`${id}-glow`} data-pane-range type="range" min="0" max="48" step="1" value={appearance.glow} onChange={event => onChange({ glow: Number(event.currentTarget.value) })} /></label>
            <HStack gap={3} vAlign="end" wrap="wrap">
              <TextInput label="Glow color hex" value={glowHex} placeholder="#d8d8d8" onChange={value => setGlowColor(value.slice(0, 7))} />
              <label className="pane-color-picker" htmlFor={`${id}-glow-color`}><span>Glow color</span><input id={`${id}-glow-color`} data-pane-color type="color" aria-label="Glow color picker" value={glowHex} onChange={event => setGlowColor(event.currentTarget.value)} /></label>
            </HStack>
          </VStack>

          <VStack gap={3} aria-label="Pane background">
            <Text type="label">BACKGROUND</Text>
            {!native && <>
              <div data-wallpaper-picker role="group" aria-label="Pane wallpaper">
                {paneWallpapers.map(({ value, label }) => <button key={value} type="button" aria-pressed={appearance.wallpaper === value} onClick={() => onChange({ wallpaper: value })}>
                  <span data-wallpaper-thumbnail aria-hidden="true" style={value === 'none' ? { backgroundColor: backgroundHex } : undefined}>
                    <PaneWallpaper wallpaper={value} />
                  </span>
                  <span>{label}</span>
                </button>)}
              </div>
              {appearance.wallpaper !== 'none' && <label className="pane-range">
                <span>Wallpaper visibility · {appearance.wallpaperStrength}%</span>
                <input type="range" aria-label="Wallpaper visibility" min="0" max="100" step="5" value={appearance.wallpaperStrength} onChange={event => onChange({ wallpaperStrength: Number(event.currentTarget.value) })} />
              </label>}
            </>}
            <Switch label="Tint this pane" value={Boolean(appearance.backgroundColor)} onChange={enabled => onChange({ backgroundColor: enabled ? backgroundHex : '' })} />
            {appearance.backgroundColor && <>
              <HStack gap={3} vAlign="end" wrap="wrap">
                <TextInput label="Background hex" value={backgroundHex} placeholder="#0b0c0f" onChange={value => setBackgroundColor(value.slice(0, 7))} />
                <label className="pane-color-picker" htmlFor={`${id}-background`}><span>Background color</span><input id={`${id}-background`} data-pane-color type="color" aria-label="Background color picker" value={appearance.backgroundColor} onChange={event => setBackgroundColor(event.currentTarget.value)} /></label>
              </HStack>
              <label className="pane-range" htmlFor={`${id}-background-strength`}><span>Background strength · {appearance.backgroundOpacity}%</span><input id={`${id}-background-strength`} data-pane-range type="range" min="20" max="100" step="1" value={appearance.backgroundOpacity} onChange={event => onChange({ backgroundOpacity: Number(event.currentTarget.value) })} /></label>
            </>}
          </VStack>

          {native && <Text type="supporting" color="secondary">The live window keeps its original resolution. Color and edge controls style this pane only.</Text>}
          {!native && <VStack gap={2}>
            <Button label={showTerminalDetails ? 'Hide terminal details' : 'Terminal details'} aria-expanded={showTerminalDetails} variant="ghost" size="sm" onClick={() => setShowTerminalDetails(!showTerminalDetails)} />
            {showTerminalDetails && <VStack gap={3} aria-label="Terminal appearance">
              <Text type="label">TERMINAL</Text>
              <Switch label="Use workspace typography" value={!customTypography} onChange={inherit => onChange(inherit ? { fontSize: null, fontFamily: 'inherit', lineHeight: null } : { fontSize: appearance.fontSize ?? 14, fontFamily: appearance.fontFamily === 'inherit' ? 'system' : appearance.fontFamily, lineHeight: appearance.lineHeight ?? 1.4 })} />
              {customTypography && <>
                <NumberInput label="Pane text size" value={appearance.fontSize ?? 14} min={10} max={24} units="px" hasNumberSteppers onChange={fontSize => onChange({ fontSize })} />
                <Selector label="Pane font" value={appearance.fontFamily} options={[{ value: 'inherit', label: 'Workspace default' }, { value: 'system', label: 'System monospace' }, { value: 'menlo', label: 'Menlo' }, { value: 'consolas', label: 'Consolas' }]} onChange={fontFamily => onChange({ fontFamily: fontFamily as PaneAppearance['fontFamily'] })} />
                <label className="pane-range" htmlFor={`${id}-line-height`}><span>Line height · {(appearance.lineHeight ?? 1.4).toFixed(1)}×</span><input id={`${id}-line-height`} data-pane-range type="range" min="1" max="2" step="0.1" value={appearance.lineHeight ?? 1.4} onChange={event => onChange({ lineHeight: Number(event.currentTarget.value) })} /></label>
              </>}
              <Selector label="Cursor style" value={appearance.cursorStyle ?? 'workspace'} options={[{ value: 'workspace', label: 'Workspace default' }, { value: 'bar', label: 'Bar' }, { value: 'block', label: 'Block' }, { value: 'underline', label: 'Underline' }]} onChange={value => onChange({ cursorStyle: value === 'workspace' ? null : value as PaneAppearance['cursorStyle'] })} />
              <Selector label="Cursor blink" value={appearance.cursorBlink === null ? 'workspace' : appearance.cursorBlink ? 'on' : 'off'} options={[{ value: 'workspace', label: 'Workspace default' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} onChange={value => onChange({ cursorBlink: value === 'workspace' ? null : value === 'on' })} />
              <Switch label="Use workspace scrollback" value={!customScrollback} onChange={inherit => onChange({ scrollback: inherit ? null : 5000 })} />
              {customScrollback && <NumberInput label="Scrollback lines" value={appearance.scrollback ?? 5000} min={100} max={50000} units="lines" hasNumberSteppers onChange={scrollback => onChange({ scrollback })} />}
              <Selector label="Terminal inset" value={appearance.padding} options={[{ value: 'tight', label: 'Tight' }, { value: 'normal', label: 'Standard' }, { value: 'roomy', label: 'Roomy' }]} onChange={padding => onChange({ padding: padding as PaneAppearance['padding'] })} />
              <Switch label="Collapse pane controls" value={appearance.collapsed} onChange={collapsed => onChange({ collapsed })} />
            </VStack>}
          </VStack>}
        </VStack>
      </StackItem>

      <HStack data-pane-customization-actions padding={3} gap={2} wrap="wrap" hAlign="between" style={{ flexShrink: 0, borderTop: '1px solid var(--color-border)' }}>
        <Button label="Reset" aria-label="Reset this pane" size="sm" variant="ghost" onClick={() => onChange(paneDefaults)} />
        <Button label="Save & apply" size="sm" onClick={() => { onSave(); onClose() }} style={{ minWidth: 112, flexShrink: 0 }} />
      </HStack>
    </VStack>
  </Dialog>
}
