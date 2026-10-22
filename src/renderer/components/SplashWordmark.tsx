import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { Heading, VStack } from '@astryxdesign/core'
import { usePreferences, useSystemReducedMotion } from '../lib/preferences'
import { INTRO_MS, launchedAt } from './LaunchIntro'

export default function SplashWordmark({ paused }: { paused: boolean }) {
  const id = useId().replace(/:/g, '')
  const prefs = usePreferences()
  const systemReduced = useSystemReducedMotion()
  const svg = useRef<SVGSVGElement>(null)
  const [height, setHeight] = useState(680)
  const still = paused || prefs.reducedMotion || systemReduced || !prefs.setupAnimation || prefs.animationSpeed === 0
  // On a cold launch the lettering waits for the intro curtain to start lifting.
  const [reveal] = useState(() => still ? null : `${Math.max(0, launchedAt + INTRO_MS * prefs.animationSpeed * .7 - performance.now())}ms`)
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
  return (
    <VStack data-splash-visual hAlign="center" vAlign="center">
      <Heading data-splash-wordmark data-wordmark-motion={still ? 'still' : 'orbit'} data-wordmark-reveal={reveal ? '' : undefined} style={reveal ? { '--wordmark-reveal-delay': reveal } as CSSProperties : undefined} level={1} aria-label="Sarin’s Swarm">
        <svg ref={svg} viewBox={`0 0 600 ${height}`} aria-hidden="true" focusable="false">
          <defs>
            {['type', 'intersection'].map(layer => (
              <pattern key={layer} id={`${id}-${layer}`} width="600" height="62" patternUnits="userSpaceOnUse">
                <text x="0" y="63" textLength="600" lengthAdjust="spacingAndGlyphs" fill={`var(--color-wordmark-${layer === 'type' ? 'ink' : 'intersection'})`}>sarin’s swarm</text>
              </pattern>
            ))}
            <mask id={`${id}-mask`}>{ring('white')}</mask>
          </defs>
          {ring('var(--color-wordmark-diamond)')}
          {['type', 'intersection'].map(layer => (
            <g key={layer} mask={layer === 'intersection' ? `url(#${id}-mask)` : undefined}>
              <g data-wordmark-scroll>
                <rect y="-62" width="600" height={height + 124} fill={`url(#${id}-${layer})`} />
              </g>
            </g>
          ))}
        </svg>
      </Heading>
    </VStack>
  )
}
