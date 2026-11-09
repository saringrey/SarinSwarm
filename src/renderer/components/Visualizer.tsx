import { useEffect, useRef, useState } from 'react'
import { Icons } from '../lib/icons'
const {AudioLines, Square, Upload, ChevronDown} = Icons
import { HStack, VStack, StackItem, Text, StatusDot } from '@astryxdesign/core'
import Button from './ui/code-button'
import IconButton from './ui/animated-icon-button'
import { useWorkspace } from '../lib/workspace'
import { publishSpectrum } from '../lib/audio'
import { onThemeChange } from '../lib/theme'
import { isMotionReduced } from '../lib/effects'
import { InlineMessage } from './ui/feedback'

type Source = 'track' | 'mic' | 'desktop'

export default function Visualizer({ onCollapse }: { onCollapse: () => void }) {
  const containerRef = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const context = useRef<AudioContext | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const playerNode = useRef<MediaElementAudioSourceNode | null>(null)
  const inputNode = useRef<MediaStreamAudioSourceNode | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const objectURL = useRef('')
  const generation = useRef(0)
  const mounted = useRef(true)
  const painting = useRef(false)
  const isVisible = useRef(true)
  const wake = useRef<(() => void) | null>(null)

  const [source, setSource] = useState<Source>('track')
  const [active, setActive] = useState(false)
  const [track, setTrack] = useState('No track loaded')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { notify } = useWorkspace()

  function begin(): void {
    painting.current = true
    wake.current?.()
  }

  function stop(): void {
    generation.current++
    painting.current = false
    inputNode.current?.disconnect()
    inputNode.current = null
    stream.current?.getTracks().forEach(item => item.stop())
    stream.current = null
    audio.current?.pause()
    if (mounted.current) {
      setActive(false)
      setBusy(false)
    }
  }

  function ensureAudio(): void {
    if (!context.current) {
      context.current = new AudioContext()
      analyser.current = context.current.createAnalyser()
      analyser.current.fftSize = 2048
      analyser.current.smoothingTimeConstant = 0.78
      playerNode.current = context.current.createMediaElementSource(audio.current!)
      playerNode.current.connect(analyser.current)
      playerNode.current.connect(context.current.destination)
    }
  }

  async function capture(next: Source): Promise<void> {
    stop()
    setSource(next)
    setError('')
    if (next === 'track') return
    const token = generation.current
    setBusy(true)
    let captured: MediaStream | undefined
    try {
      captured =
        next === 'mic'
          ? await navigator.mediaDevices.getUserMedia({ audio: true })
          : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      if (!mounted.current || token !== generation.current) {
        captured.getTracks().forEach(item => item.stop())
        return
      }
      if (!captured.getAudioTracks().length) {
        throw new Error('No desktop audio track was provided. Enable system audio sharing, or use microphone / local track.')
      }
      ensureAudio()
      await context.current!.resume()
      if (!mounted.current || token !== generation.current) {
        captured.getTracks().forEach(item => item.stop())
        return
      }
      stream.current = captured
      inputNode.current = context.current!.createMediaStreamSource(captured)
      inputNode.current.connect(analyser.current!)
      captured.getTracks().forEach(item => item.addEventListener('ended', stop, { once: true }))
      begin()
      setActive(true)
    } catch (err) {
      captured?.getTracks().forEach(item => item.stop())
      if (mounted.current && token === generation.current) {
        setError(err instanceof Error ? err.message : String(err))
      }
    } finally {
      if (mounted.current && token === generation.current) setBusy(false)
    }
  }

  async function load(file?: File): Promise<void> {
    if (!file) return
    if (!/\.(mp3|wav|ogg|m4a|flac)$/i.test(file.name) || file.size > 100 * 1024 * 1024) {
      notify('Choose an audio track under 100 MB (MP3, WAV, OGG, M4A, FLAC).')
      return
    }
    stop()
    setSource('track')
    setError('')
    if (objectURL.current) URL.revokeObjectURL(objectURL.current)
    objectURL.current = URL.createObjectURL(file)
    audio.current!.src = objectURL.current
    setTrack(file.name)
    try {
      ensureAudio()
      await context.current!.resume()
      await audio.current!.play()
      begin()
      setActive(true)
    } catch (err) {
      setError(`Playback failed: ${String(err)}`)
    }
  }

  useEffect(() => {
    mounted.current = true
    const element = canvas.current!
    const parent = element.parentElement!
    let width = 0, height = 0, frame = 0, previous = 0
    const peaks = new Float32Array(40), hold = new Float32Array(40)
    const data = new Uint8Array(1024)

    let meterActive = '#dfeaf0'
    let meterMuted = '#211f1c'
    let meterPeak = '#d7dee2'

    function updateTokens() {
      const style = getComputedStyle(element)
      meterActive = style.getPropertyValue('--meter-active').trim() || style.color || '#dfeaf0'
      meterMuted =
        style.getPropertyValue('--meter-muted').trim() ||
        style.getPropertyValue('--color-background-muted').trim() ||
        '#211f1c'
      meterPeak = style.getPropertyValue('--meter-peak').trim() || style.getPropertyValue('--accent').trim() || '#d7dee2'
    }
    updateTokens()
    const offTheme = onThemeChange(updateTokens)

    const resize = () => {
      width = parent.clientWidth
      height = Math.max(70, parent.clientHeight)
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      element.width = width * dpr
      element.height = height * dpr
      element.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (!painting.current) rest()
    }
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(parent)

    const intersectionObserver = new IntersectionObserver(entries => {
      isVisible.current = entries.some(e => e.isIntersecting)
      if (!isVisible.current) {
        cancelAnimationFrame(frame)
      } else if (painting.current) {
        wake.current?.()
      }
    })
    if (containerRef.current) intersectionObserver.observe(containerRef.current)

    const render = (time: number) => {
      if (!painting.current) {
        rest()
        return
      }
      frame = requestAnimationFrame(render)
      if (document.hidden || !isVisible.current || time - previous < 32 || width < 10) return
      previous = time

      if (isMotionReduced()) {
        rest()
        return
      }

      draw()
    }

    function draw(): void {
      const ctx = element.getContext('2d')!
      ctx.clearRect(0, 0, width, height)
      const count = Math.max(12, Math.min(40, Math.floor(width / 9)))
      const segments = Math.max(8, Math.floor((height - 18) / 5))
      const barWidth = (width - 20) / count

      if (painting.current && analyser.current) {
        analyser.current.getByteFrequencyData(data)
      } else {
        data.fill(0)
      }

      const sampleRate = context.current?.sampleRate || 48000
      const nyquist = sampleRate / 2
      const binCount = 1024
      const fMin = 60
      const fMax = 16000

      for (let i = 0; i < count; i++) {
        const uStart = i / count
        const uEnd = (i + 1) / count
        const freqStart = fMin * Math.pow(fMax / fMin, uStart)
        const freqEnd = fMin * Math.pow(fMax / fMin, uEnd)

        const startBin = Math.max(1, Math.min(binCount - 1, Math.floor((freqStart / nyquist) * binCount)))
        const endBin = Math.max(startBin + 1, Math.min(binCount, Math.ceil((freqEnd / nyquist) * binCount)))

        let value = 0
        for (let bin = startBin; bin < endBin; bin++) {
          value = Math.max(value, data[bin])
        }

        const level = (value / 255) * segments
        if (level >= peaks[i]) {
          peaks[i] = level
          hold[i] = 16
        } else if (hold[i] > 0) {
          hold[i]--
        } else {
          peaks[i] = Math.max(0, peaks[i] - 0.25)
        }

        for (let j = 0; j < segments; j++) {
          ctx.fillStyle = j < level ? meterActive : meterMuted
          ctx.fillRect(10 + i * barWidth, height - 9 - j * 5, Math.max(2, barWidth - 3), 3)
        }
        if (peaks[i] > 0) {
          ctx.fillStyle = meterPeak
          ctx.fillRect(10 + i * barWidth, height - 9 - Math.floor(peaks[i]) * 5, Math.max(2, barWidth - 3), 2)
        }
      }
    }

    function rest(): void {
      cancelAnimationFrame(frame)
      data.fill(0)
      peaks.fill(0)
      hold.fill(0)
      if (width > 10) draw()
    }

    wake.current = () => {
      cancelAnimationFrame(frame)
      previous = 0
      frame = requestAnimationFrame(render)
    }

    const onVisibility = () => {
      if (document.hidden) cancelAnimationFrame(frame)
      else if (painting.current && isVisible.current) wake.current?.()
    }
    document.addEventListener('visibilitychange', onVisibility)
    resize()

    return () => {
      mounted.current = false
      stop()
      offTheme()
      resizeObserver.disconnect()
      intersectionObserver.disconnect()
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', onVisibility)
      wake.current = null
      playerNode.current?.disconnect()
      void context.current?.close()
      if (objectURL.current) URL.revokeObjectURL(objectURL.current)
    }
  }, [])

  const sourceName = source === 'mic' ? 'Microphone' : source === 'desktop' ? 'System audio' : track

  useEffect(() => {
    if (active && analyser.current) publishSpectrum({ analyser: analyser.current, label: sourceName })
    else publishSpectrum(null)
  }, [active, sourceName])

  useEffect(() => () => publishSpectrum(null), [])

  const fMin = 60, fMax = 16000
  const pos1k = `${Math.round((Math.log(1000 / fMin) / Math.log(fMax / fMin)) * 100)}%`

  return (
    <VStack
      as="section"
      ref={containerRef}
      className="widget"
      aria-label="Spectrum"
      gap={2}
      padding={3}
      style={{ height: '100%', overflow: 'hidden' }}
      onDragOver={event => event.preventDefault()}
      onDrop={event => {
        event.preventDefault()
        void load(event.dataTransfer.files[0])
      }}
    >
      <HStack gap={2} vAlign="center" style={{ flexShrink: 0 }}>
        <AudioLines style={{ width: 'var(--spacing-4)', height: 'var(--spacing-4)' }} />
        <Text data-masthead style={{ textTransform: 'none' }}>Spectrum</Text>
        <StackItem size="fill" />
        <StatusDot variant={active ? 'success' : 'neutral'} label={active ? 'Live' : 'Idle'} />
        <Text type="supporting" color="secondary">{active ? 'Live' : 'Idle'}</Text>
        <IconButton label="Collapse Spectrum" size="sm" variant="ghost" icon={<ChevronDown />} onClick={onCollapse} />
      </HStack>

      <VStack gap={1} style={{ flexShrink: 0 }}>
        <Text type="supporting" weight="medium" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sourceName}</Text>
        <Text type="supporting" color="secondary">{active ? 'Analysing · 2048-point FFT' : 'No signal connected'}</Text>
      </VStack>

      <VStack className="spectrum" style={{ flex: 1, minHeight: 'calc(var(--spacing-10) * 2)', position: 'relative' }}>
        <canvas ref={canvas} role="img" aria-label="Live audio frequency spectrum" />
        <div
          className="spectrum-axis"
          style={{
            position: 'absolute',
            inset: 'auto 10px 5px 10px',
            pointerEvents: 'none',
            fontSize: '9px',
            fontFamily: 'var(--font-mono)',
            color: 'var(--fg-3)',
          }}
        >
          <span style={{ position: 'absolute', left: '0%' }}>60 Hz</span>
          <span style={{ position: 'absolute', left: pos1k, transform: 'translateX(-50%)' }}>1k</span>
          <span style={{ position: 'absolute', right: '0%' }}>16k</span>
        </div>
      </VStack>

      <HStack gap={1} vAlign="center" style={{ flexShrink: 0 }}>
        <Button
          size="sm"
          label="Track"
          variant={source === 'track' ? 'secondary' : 'ghost'}
          style={{ flex: 1, minWidth: 0, paddingInline: 'var(--spacing-1)' }}
          aria-pressed={source === 'track'}
          onClick={() => {
            fileInput.current?.click()
          }}
        />
        <Button
          size="sm"
          label="Mic"
          variant={source === 'mic' ? 'secondary' : 'ghost'}
          style={{ flex: 1, minWidth: 0, paddingInline: 'var(--spacing-1)' }}
          aria-pressed={source === 'mic'}
          isDisabled={busy}
          onClick={() => void capture('mic')}
        />
        <Button
          size="sm"
          label="Screen"
          variant={source === 'desktop' ? 'secondary' : 'ghost'}
          style={{ flex: 1, minWidth: 0, paddingInline: 'var(--spacing-1)' }}
          aria-pressed={source === 'desktop'}
          isDisabled={busy}
          onClick={() => void capture('desktop')}
        />
        <IconButton size="sm" label="Stop audio capture" icon={<Square />} variant="ghost" onClick={stop} />
      </HStack>

      <audio
        ref={audio}
        controls
        aria-label="Audio playback"
        style={{ display: source === 'track' && objectURL.current ? 'block' : 'none', width: '100%', height: 'var(--size-element-md)' }}
        onPlay={() => {
          ensureAudio()
          void context.current?.resume()
          begin()
          setActive(true)
        }}
        onPause={() => {
          painting.current = false
          setActive(false)
        }}
        onEnded={() => {
          painting.current = false
          setActive(false)
        }}
      />
      <input
        ref={fileInput}
        type="file"
        accept=".mp3,.wav,.ogg,.m4a,.flac"
        hidden
        onChange={event => {
          const file = event.target.files?.[0]
          if (file) void load(file)
          event.target.value = ''
        }}
      />

      {error ? (
        <InlineMessage type="supporting">{error}</InlineMessage>
      ) : (
        <HStack gap={1} style={{ flexShrink: 0 }}>
          <Upload size={12} />
          <Text type="supporting" color="secondary">{busy ? 'Waiting for permission…' : 'Drop audio to analyse'}</Text>
        </HStack>
      )}
    </VStack>
  )
}
