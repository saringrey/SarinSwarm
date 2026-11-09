import type { ResourceMetrics, AgentResourceSnapshot } from '../shared/bridge'
import { parseProcessRows, processTree, readProcessTable, type ProcessRow } from './resource-sample'

/** Where the monitor finds live agent sessions: pane id to the session's root process. */
export interface SessionProcesses { processes(): Map<string, { pid: number; startedAt: number }> }
type ProcessTable = () => Promise<ProcessRow[]>
const systemTable: ProcessTable = async () => parseProcessRows((await readProcessTable()).output)

/**
 * Measures each agent pane's process tree (CPU and resident memory, summed over the shell and
 * everything it started) and broadcasts the result. It reads the process table once per tick for all
 * panes, and it only runs while something is subscribed, so an idle app does not keep sampling.
 */
export class ResourceMonitor {
  private metrics = new Map<string, ResourceMetrics>()
  private subscribers = new Set<(snapshots: AgentResourceSnapshot[]) => void>()
  private interval: ReturnType<typeof setInterval> | null = null
  private intervalMs = 2000
  private polling = false

  constructor(private sessions: SessionProcesses, private table: ProcessTable = systemTable) {}

  /** Starts sampling. Subscribing starts it too, so callers rarely need this directly. */
  start(intervalMs = this.intervalMs): void {
    if (this.interval) return
    this.intervalMs = intervalMs
    this.interval = setInterval(() => void this.poll(), intervalMs)
    this.interval.unref?.()
    void this.poll()
  }

  stop(): void {
    if (this.interval) { clearInterval(this.interval); this.interval = null }
  }

  get running(): boolean { return this.interval !== null }

  /** Samples every live session once. A tick that is still waiting on the process table is not overlapped. */
  async poll(): Promise<void> {
    if (this.polling) return
    this.polling = true
    try {
      const sessions = this.sessions.processes()
      // Panes that have closed must not keep their last reading forever.
      for (const id of this.metrics.keys()) if (!sessions.has(id)) this.metrics.delete(id)
      if (!sessions.size) { this.broadcast([]); return }
      let rows: ProcessRow[]
      try { rows = await this.table() } catch { return }
      const now = Date.now(), snapshots: AgentResourceSnapshot[] = []
      for (const [panelId, { pid, startedAt }] of sessions) {
        const tree = processTree(rows, pid)
        if (!tree.length) { this.metrics.delete(panelId); continue }
        const metrics: ResourceMetrics = {
          cpu: tree.reduce((sum, row) => sum + row[2], 0),
          memory: tree.reduce((sum, row) => sum + row[3], 0) / 1024,
          uptime: Math.max(0, (now - startedAt) / 1000)
        }
        this.metrics.set(panelId, metrics)
        snapshots.push({ panelId, agentIndex: this.extractAgentIndex(panelId), metrics, timestamp: now })
      }
      this.broadcast(snapshots)
    } finally { this.polling = false }
  }

  /** Extract agent index from panel ID (e.g., "panel-1" -> 1). */
  private extractAgentIndex(panelId: string): number {
    const match = panelId.match(/-(\d+)$/)
    return match ? parseInt(match[1], 10) : 0
  }

  /** The most recent reading for a pane, or undefined when it has none (not running, or not measured yet). */
  getMetrics(panelId: string): ResourceMetrics | undefined {
    return this.metrics.get(panelId)
  }

  getAllMetrics(): Record<string, ResourceMetrics> {
    return Object.fromEntries(this.metrics)
  }

  /** Subscribes to readings and starts sampling; the returned function unsubscribes and stops when nobody is left. */
  subscribe(callback: (snapshots: AgentResourceSnapshot[]) => void): () => void {
    this.subscribers.add(callback)
    this.start()
    return () => {
      this.subscribers.delete(callback)
      if (!this.subscribers.size) this.stop()
    }
  }

  private broadcast(snapshots: AgentResourceSnapshot[]): void {
    for (const sub of this.subscribers) {
      try { sub([...snapshots]) } catch { /* one failing subscriber must not starve the others */ }
    }
  }
}
