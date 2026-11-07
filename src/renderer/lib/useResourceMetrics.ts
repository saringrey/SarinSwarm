import { useEffect, useState } from 'react'
import type { AgentResourceSnapshot } from '../../shared/bridge'

/**
 * React hook for subscribing to resource metrics updates.
 * Returns an array of snapshots filtered by the provided panel IDs (if specified).
 */
export function useResourceMetrics(panelIds?: string[]): AgentResourceSnapshot[] {
  const [snapshots, setSnapshots] = useState<AgentResourceSnapshot[]>([])

  useEffect(() => {
    // Handler for resource update events from main process
    const handler = (_event: any, snapshots: AgentResourceSnapshot[]) => {
      if (!panelIds || panelIds.length === 0) {
        setSnapshots(snapshots)
      } else {
        // Filter snapshots to only include those for the requested panel IDs
        setSnapshots(snapshots.filter(s => panelIds.includes(s.panelId)))
      }
    }

    // Get the IPC renderer from the swarm bridge
    const swarm = (window as any).swarm
    const ipcRenderer = swarm?.window?.webContents?.ipcRenderer || (window as any).electron?.ipcRenderer
    
    if (ipcRenderer) {
      ipcRenderer.on('resource:update', handler)
      ipcRenderer.send('resource:subscribe')
    }

    // Cleanup on unmount
    return () => {
      if (ipcRenderer) {
        ipcRenderer.removeListener('resource:update', handler)
        ipcRenderer.send('resource:unsubscribe')
      }
    }
  }, [panelIds?.join(',')])

  return snapshots
}

/**
 * Hook to get resource metrics for a specific panel.
 * Returns the most recent metrics snapshot for the given panel ID.
 */
export function usePanelResourceMetrics(panelId: string): AgentResourceSnapshot | null {
  const snapshots = useResourceMetrics([panelId])
  return snapshots.length > 0 ? snapshots[snapshots.length - 1] : null
}

/**
 * Hook to get the most recent metrics for all panels.
 */
export function useAllResourceMetrics(): AgentResourceSnapshot[] {
  return useResourceMetrics()
}
