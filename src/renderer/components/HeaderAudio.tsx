import { useEffect, useRef, useSyncExternalStore } from 'react'
import { Button, HStack, StatusDot } from '@astryxdesign/core'
import { Icons } from '../lib/icons'
const {AudioLines, Waves, ChevronDown, ChevronUp} = Icons
import IconButton from './ui/animated-icon-button'
import { spectrumFeed, subscribeSpectrum } from '../lib/audio'
import { setPreferences, usePreferences } from '../lib/preferences'
import { useWorkspace } from '../lib/workspace'

/** A read-only view of the existing audio graph; closing controls keeps it live. */
export default function HeaderAudio({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const feed = useSyncExternalStore(subscribeSpectrum, spectrumFeed)
  const prefs = usePreferences()
  const { notify } = useWorkspace()
  const mode = prefs.audioDisplay

  useEffect(() => {
    const element = canvas.current!, ctx = element.getContext('2d')
    if (!ctx) return
    const data = new Uint8Array(mode === 'waveform' ? feed?.analyser.fftSize ?? 2048 : feed?.analyser.frequencyBinCount ?? 1024)
    let width = 0, height = 0, frame = 0, previous = 0
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    function draw() {
      ctx!.clearRect(0, 0, width, height)
      ctx!.fillStyle = ctx!.strokeStyle = getComputedStyle(element).color
      ctx!.lineWidth = 1
      if (mode === 'waveform') {
        if (feed) feed.analyser.getByteTimeDomainData(data)
        else data.fill(128)
        ctx!.beginPath()
        for (let x = 0; x < width; x++) {
          const value = (data[Math.floor(x / width * data.length)] - 128) / 128
          const y = height / 2 + value * (height / 2 - 1)
          if (!x) ctx!.moveTo(x, y); else ctx!.lineTo(x, y)
        }
        ctx!.stroke()
      } else {
        if (feed) feed.analyser.getByteFrequencyData(data)
        else data.fill(0)
        const count = Math.max(12, Math.floor(width / 4)), step = width / count
        for (let i = 0; i < count; i++) {
          const start = Math.floor((i / count) ** 2.2 * data.length)
          const end = Math.max(start + 1, Math.floor(((i + 1) / count) ** 2.2 * data.length))
          let value = 0
          for (let bin = start; bin < end; bin++) value = Math.max(value, data[bin])
          const bar = Math.max(1, value / 255 * height)
          ctx!.fillRect(Math.round(i * step), Math.round((height - bar) / 2), Math.max(1, Math.floor(step) - 2), Math.ceil(bar))
        }
      }
    }
    function render(time: number) {
      if (!feed || document.hidden) return
      if (time - previous >= (prefs.reducedMotion || motion.matches ? 125 : 32)) { draw(); previous = time }
      frame = requestAnimationFrame(render)
    }
    function resize() {
      const size = element.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1)
      width = size.width; height = size.height
      element.width = Math.round(width * dpr); element.height = Math.round(height * dpr)
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
      draw()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    const visibility = () => { cancelAnimationFrame(frame); if (!document.hidden && feed) frame = requestAnimationFrame(render) }
    document.addEventListener('visibilitychange', visibility)
    resize(); visibility()
    return () => { observer.disconnect(); cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', visibility) }
  }, [feed, mode, prefs.reducedMotion])

  return <HStack data-header-audio gap={0.5} vAlign="center" style={{flexShrink:0}}>
    <Button label={expanded ? 'Collapse audio controls' : 'Expand audio controls'} variant="ghost" size="sm"
      tooltip={feed ? `Live · ${feed.label}` : 'Audio idle · choose a source'} aria-expanded={expanded} aria-controls="sidebar-spectrum"
      onClick={onToggle}>
      <HStack gap={2} vAlign="center">
        <StatusDot variant={feed ? 'success' : 'neutral'} label={feed ? `Live audio: ${feed.label}` : 'Audio idle'} />
        <canvas ref={canvas} role="img" aria-label={`Header audio ${mode} · ${feed ? `Live · ${feed.label}` : 'Idle'}`}
          style={{width:'var(--swarm-audio-width)',height:'var(--spacing-6)',display:'block',color:feed ? 'var(--color-text-primary)' : 'var(--color-text-secondary)'}} />
        {expanded ? <ChevronUp /> : <ChevronDown />}
      </HStack>
    </Button>
    <IconButton label={mode === 'spectrum' ? 'Switch to waveform' : 'Switch to spectrum'} size="sm" variant="ghost"
      icon={mode === 'spectrum' ? <Waves /> : <AudioLines />} onClick={() => {
        try { setPreferences({audioDisplay:mode === 'spectrum' ? 'waveform' : 'spectrum'}) }
        catch (error) { notify(String(error), 'error') }
      }} />
  </HStack>
}
