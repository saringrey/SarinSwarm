import { useEffect, useRef, useState } from 'react'
import { Text, VStack } from '@astryxdesign/core'
import AsciiFlower from './ui/ascii-flower'

/**
 * The dithered flower and the wordmark, full screen, while the swarm works.
 * Any key, click or deliberate mouse movement wakes it; a twitch does not.
 */
export default function Screensaver({ summary, onWake }: { summary: string; onWake: () => void }) {
  const [now, setNow] = useState(() => new Date())
  const origin = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const clock = setInterval(() => setNow(new Date()), 15_000)
    const wake = () => onWake()
    const move = (event: PointerEvent) => {
      origin.current ??= { x: event.clientX, y: event.clientY }
      if (Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 24) onWake()
    }
    // Arm after a beat, so the keystroke or click that started it does not end it.
    const arm = setTimeout(() => {
      window.addEventListener('keydown', wake, true)
      window.addEventListener('pointerdown', wake, true)
      window.addEventListener('pointermove', move, true)
    }, 500)
    return () => {
      clearInterval(clock); clearTimeout(arm)
      window.removeEventListener('keydown', wake, true)
      window.removeEventListener('pointerdown', wake, true)
      window.removeEventListener('pointermove', move, true)
    }
  }, [onWake])
  return (
    <div data-screensaver role="dialog" aria-label="Screensaver" aria-modal="true">
      <AsciiFlower />
      <VStack data-screensaver-copy gap={2}>
        <Text data-screensaver-time>{now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Text>
        <Text data-screensaver-wordmark>sarin’s swarm.</Text>
        <Text data-screensaver-summary role="status">{summary}</Text>
        <Text type="supporting" color="secondary">Press any key to return</Text>
      </VStack>
    </div>
  )
}
