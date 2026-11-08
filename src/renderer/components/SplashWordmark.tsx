import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { Heading, VStack } from '@astryxdesign/core'
import { usePreferences, useSystemReducedMotion } from '../lib/preferences'
import { INTRO_MS, launchedAt, randomGlyph } from './LaunchIntro'

const NAME = 'sarinswarm'
const LINE = 62
/** Share of the window height, at each edge, over which the lettering decays. */
const DECAY_ZONE = .11
/** How often the corrupted glyphs reshuffle, in ms. */
const FLICKER_MS = 280

// Stable per-letter noise so still mode decays the same way every time.
const hash = (row: number, column: number) => {
  const value = Math.sin(row * 127.1 + column * 311.7) * 43758.5453
  return value - Math.floor(value)
}

/** `echo` draws a smaller, fainter second column to the left that drifts a little slower, for depth. */
export default function SplashWordmark({ echo = false }: { echo?: boolean }) {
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
    const period = (echo ? 3400 : 2900) / Math.max(prefs.animationSpeed, .1)
    const zone = height * DECAY_ZONE
    let frame = 0, lastTick = -Infinity
    // Which letters are currently scrambled, and the glyph each one shows.
    const shown: (string | null)[] = Array(rows * NAME.length).fill(null)
    // A re-run (after a resize) starts clean, so no letter stays stuck on a glyph from the last run.
    letters.forEach(layer => layer.forEach((node, index) => { node.textContent = NAME[index % NAME.length]; node.style.opacity = '1' }))
    const paint = (now: number) => {
      const offset = still ? 0 : -((now % period) / period) * LINE
      const tick = !still && now - lastTick >= FLICKER_MS
      if (tick) lastTick = now
      const corrupt: number[] = []
      for (let row = 0; row < rows; row++) {
        const baseline = row * LINE + offset
        const edge = Math.min(baseline - LINE * .35, height - baseline + LINE * .35)
        const decay = Math.min(1, Math.max(0, 1 - edge / zone))
        const opacity = String(Math.max(0, 1 - decay ** 2.2))
        lines.forEach(layer => { layer[row].style.opacity = opacity })
        for (let column = 0; column < NAME.length; column++) {
          const index = row * NAME.length + column
          // Each letter has a fixed threshold, so it joins the decay once and stays scrambled until it recovers.
          const scrambled = hash(row, column) < decay ** 1.6 * .8
          if (!scrambled) {
            if (shown[index] !== null) { shown[index] = null; letters.forEach(layer => { layer[index].textContent = NAME[column]; layer[index].style.opacity = '1' }) }
            continue
          }
          corrupt.push(index)
          if (shown[index] === null) {
            shown[index] = randomGlyph()
            letters.forEach(layer => { layer[index].textContent = shown[index]; layer[index].style.opacity = String(.6 + hash(column, row) * .4) })
          }
        }
      }
      // Only one or two scrambled letters change glyph per beat.
      if (tick && corrupt.length) {
        for (let n = Math.random() < .5 ? 1 : 2; n > 0; n--) {
          const index = corrupt[Math.floor(Math.random() * corrupt.length)]
          shown[index] = randomGlyph()
          letters.forEach(layer => { layer[index].textContent = shown[index] })
        }
      }
      scrollers.forEach(group => group.setAttribute('transform', `translate(0 ${offset})`))
      if (!still) frame = requestAnimationFrame(paint)
    }
    frame = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(frame)
  }, [height, rows, still, prefs.animationSpeed, echo])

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
      <Heading data-splash-wordmark data-wordmark-echo={echo ? '' : undefined} data-wordmark-motion={still ? 'still' : 'orbit'} data-wordmark-reveal={reveal ? '' : undefined} style={reveal ? { '--wordmark-reveal-delay': reveal } as CSSProperties : undefined} level={echo ? 2 : 1} aria-label={echo ? undefined : 'SarinSwarm'} aria-hidden={echo ? true : undefined}>
        <svg ref={svg} viewBox={`0 0 600 ${height}`} aria-hidden="true" focusable="false">
          {!echo && <defs>
            <mask id={`${id}-mask`}>{ring('white')}</mask>
          </defs>}
          {!echo && ring('var(--color-wordmark-diamond)')}
          {lettering('ink')}
          {!echo && <g mask={`url(#${id}-mask)`}>{lettering('intersection')}</g>}
        </svg>
      </Heading>
    </VStack>
  )
}
