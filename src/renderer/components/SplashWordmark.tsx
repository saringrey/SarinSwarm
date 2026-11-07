import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { Heading, VStack } from '@astryxdesign/core'
import { usePreferences, useSystemReducedMotion } from '../lib/preferences'
import { INTRO_MS, launchedAt, randomGlyph } from './LaunchIntro'

const NAME = 'sarinswarm'
const LINE = 62
/** Share of the window height, at each edge, over which the lettering decays. */
const DECAY_ZONE = .11
/** How often the corrupted glyphs reshuffle, in ms. */
const FLICKER_MS = 220

// Stable per-letter noise so still mode decays the same way every time.
const hash = (row: number, column: number) => {
  const value = Math.sin(row * 127.1 + column * 311.7) * 43758.5453
  return value - Math.floor(value)
}

export default function SplashWordmark() {
  const id = useId().replace(/:/g, '')
  const prefs = usePreferences()
  const systemReduced = useSystemReducedMotion()
  const svg = useRef<SVGSVGElement>(null)
  const [height, setHeight] = useState(680)
  const still = prefs.reducedMotion || systemReduced || !prefs.setupAnimation || prefs.animationSpeed === 0
  // On a cold launch the lettering waits for the boot screen to start lifting.
  const [reveal] = useState(() => still ? null : `${Math.max(0, launchedAt + INTRO_MS * prefs.animationSpeed * .78 - performance.now())}ms`)
  const rows = Math.ceil(height / LINE) + 2

  useEffect(() => {
    const node = svg.current
    if (!node) return
    const observer = new ResizeObserver(() => {
      const bounds = node.getBoundingClientRect()
      if (bounds.width) setHeight(600 * bounds.height / bounds.width)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  // Lines scroll upward; near the top and bottom of the window each letter has a
  // growing chance to be swapped for a random glyph and to fade, so the name looks
  // like it is digitally decaying as it leaves the frame.
  useEffect(() => {
    const node = svg.current
    if (!node) return
    const scrollers = [...node.querySelectorAll<SVGGElement>('[data-wordmark-scroll]')]
    const letters = scrollers.map(group => [...group.querySelectorAll<SVGTSpanElement>('tspan')])
    const lines = scrollers.map(group => [...group.querySelectorAll<SVGTextElement>('text')])
    const period = 3600 / Math.max(prefs.animationSpeed, .1)
    const zone = height * DECAY_ZONE
    let frame = 0, lastFlicker = -Infinity
    const paint = (now: number) => {
      const offset = still ? 0 : -((now % period) / period) * LINE
      const flicker = still || now - lastFlicker >= FLICKER_MS
      if (flicker) lastFlicker = now
      for (let row = 0; row < rows; row++) {
        const baseline = row * LINE + offset
        const edge = Math.min(baseline - LINE * .35, height - baseline + LINE * .35)
        const decay = Math.min(1, Math.max(0, 1 - edge / zone))
        const opacity = String(Math.max(0, 1 - decay ** 2.2))
        const jitter = decay > .7 && flicker && !still ? (Math.random() - .5) * 3 * decay : 0
        lines.forEach(layer => {
          const line = layer[row]
          line.style.opacity = opacity
          if (flicker) line.setAttribute('x', String(jitter))
        })
        if (!flicker) continue
        for (let column = 0; column < NAME.length; column++) {
          const noise = still ? hash(row, column) : Math.random()
          const corrupt = noise < decay ** 1.6 * .8
          const glyph = corrupt ? randomGlyph() : NAME[column]
          const alpha = corrupt ? String(.55 + (still ? hash(column, row) : Math.random()) * .45) : '1'
          letters.forEach(layer => {
            const letter = layer[row * NAME.length + column]
            if (letter.textContent !== glyph) letter.textContent = glyph
            letter.style.opacity = alpha
          })
        }
      }
      scrollers.forEach(group => group.setAttribute('transform', `translate(0 ${offset})`))
      if (!still) frame = requestAnimationFrame(paint)
    }
    frame = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(frame)
  }, [height, rows, still, prefs.animationSpeed])

  // Drawn twice rather than <use>d: CSS animations don't reach <use> instances.
  const ring = (fill: string) => (
    <g data-wordmark-orbit fill={fill}>
      {Array.from({ length: 8 }, (_, index) => (
        <g key={index} transform={`translate(300 ${height / 2}) rotate(${index * 45}) translate(0 -174) rotate(45)`}>
          <rect data-wordmark-diamond x="-44" y="-44" width="88" height="88" style={{ '--diamond-index': index } as CSSProperties} />
        </g>
      ))}
    </g>
  )
  const lettering = (layer: 'ink' | 'intersection') => (
    <g data-wordmark-scroll data-wordmark-layer={layer} fill={`var(--color-wordmark-${layer})`}>
      {Array.from({ length: rows }, (_, row) => (
        <text key={row} y={row * LINE} textLength="600" lengthAdjust="spacingAndGlyphs">
          {NAME.split('').map((letter, column) => <tspan key={column}>{letter}</tspan>)}
        </text>
      ))}
    </g>
  )
  return (
    <VStack data-splash-visual hAlign="center" vAlign="center">
      <Heading data-splash-wordmark data-wordmark-motion={still ? 'still' : 'orbit'} data-wordmark-reveal={reveal ? '' : undefined} style={reveal ? { '--wordmark-reveal-delay': reveal } as CSSProperties : undefined} level={1} aria-label="SarinSwarm">
        <svg ref={svg} viewBox={`0 0 600 ${height}`} aria-hidden="true" focusable="false">
          <defs>
            <mask id={`${id}-mask`}>{ring('white')}</mask>
          </defs>
          {ring('var(--color-wordmark-diamond)')}
          {lettering('ink')}
          <g mask={`url(#${id}-mask)`}>{lettering('intersection')}</g>
        </svg>
      </Heading>
    </VStack>
  )
}
