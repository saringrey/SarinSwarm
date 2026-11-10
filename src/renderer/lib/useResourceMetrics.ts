import { useEffect, useState } from 'react'
import type { AgentResourceSnapshot } from '../../shared/bridge'

/** One main-process subscription per window, however many components are listening. */
const listeners = new Set<(snapshots: AgentResourceSnapshot[]) => void>()
let detach: (() => void) | undefined
function listen(callback: (snapshots: AgentResourceSnapshot[]) => void): () => void {
  const api = window.swarm?.resource
  if (!api) return () => {}
  listeners.add(callback)
  if (!detach) {
    const off = api.onUpdate(snapshots => listeners.forEach(fn => fn(snapshots)))
    void api.subscribe().catch(() => undefined)
    detach = () => { off(); void api.unsubscribe().catch(() => undefined) }
  }
  return () => {
    listeners.delete(callback)
    if (!listeners.size) { detach?.(); detach = undefined }
  }
}

/**
 * Live CPU and memory readings for agent panes, filtered to the given pane ids when provided.
 * Readings arrive about every two seconds while at least one component is subscribed.
 */
export function useResourceMetrics(panelIds?: string[]): AgentResourceSnapshot[] {
  const [snapshots, setSnapshots] = useState<AgentResourceSnapshot[]>([])
  const key = panelIds?.join(',') ?? ''
  useEffect(() => {
    const wanted = key ? new Set(key.split(',')) : null
    return listen(next => setSnapshots(wanted ? next.filter(item => wanted.has(item.panelId)) : next))
  }, [key])
  return snapshots
}

/** The most recent reading for one pane, or null when it is not running. */
export function usePanelResourceMetrics(panelId: string): AgentResourceSnapshot | null {
  const snapshots = useResourceMetrics([panelId])
  return snapshots.at(-1) ?? null
}

/** The most recent readings for every running pane. */
export function useAllResourceMetrics(): AgentResourceSnapshot[] {
  return useResourceMetrics()
}
