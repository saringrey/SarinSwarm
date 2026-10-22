import { useEffect, useState, type CSSProperties } from 'react'
import { usePreferences, useSystemReducedMotion } from '../lib/preferences'

export const INTRO_MS = 1700
// Module evaluation is app launch; the splash wordmark times its entrance from it.
export const launchedAt = performance.now()

// The splash wordmark's eight-diamond ring gathers around the name, then the
// curtain lifts. It never takes pointer events, so nothing waits on it.
export default function LaunchIntro() {
  const prefs = usePreferences()
  const systemReduced = useSystemReducedMotion()
  const [playing, setPlaying] = useState(() => prefs.launchIntro && !prefs.reducedMotion && !systemReduced && prefs.animationSpeed > 0)

  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => setPlaying(false), INTRO_MS * prefs.animationSpeed + 100)
    return () => clearTimeout(timer)
  }, [playing])

  if (!playing) return null
  return (
    <div data-launch-intro aria-hidden="true">
      <div data-launch-intro-ring>
        {Array.from({ length: 8 }, (_, index) => (
          <span key={index} data-launch-intro-diamond style={{ '--intro-index': index } as CSSProperties} />
        ))}
      </div>
      <span data-launch-intro-name>sarin’s swarm</span>
    </div>
  )
}
