import { useSyncExternalStore } from 'react'

/** The playing album art's colour, shared from the Spotify widget to the flower's glow. */
let color: string | undefined
const listeners = new Set<() => void>()
export function setNowPlayingColor(next: string | undefined): void {
  if (next === color) return
  color = next
  listeners.forEach(listener => listener())
}
export function useNowPlayingColor(): string | undefined {
  return useSyncExternalStore(callback => { listeners.add(callback); return () => { listeners.delete(callback) } }, () => color)
}
