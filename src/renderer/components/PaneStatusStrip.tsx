import { useEffect, useState } from 'react'
import { Text } from '@astryxdesign/core'

export function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000)), minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60)
  return hours ? `${hours}h ${String(minutes % 60).padStart(2, '0')}m` : minutes ? `${minutes}m ${String(seconds % 60).padStart(2, '0')}s` : `${seconds}s`
}

/** How long this session has run and which branch it works on, without opening the sidebar. */
export default function PaneStatusStrip({ startedAt, running, branch }: { startedAt?: number; running: boolean; branch?: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  return <>
    {branch && <Text data-pane-branch type="supporting" color="secondary" maxLines={1} aria-label={`Branch ${branch}`}>⎇ {branch}</Text>}
    {running && startedAt && <Text data-pane-elapsed type="supporting" color="secondary" aria-label={`Running for ${elapsed(now - startedAt)}`}>{elapsed(now - startedAt)}</Text>}
  </>
}
