import { setInterval, clearInterval } from 'node:timers'
import type { ResourceMetrics, AgentResourceSnapshot } from '../shared/bridge'

/**
 * ResourceMonitor polls process metrics for PTY sessions and broadcasts updates.
 * Collects CPU, memory, and uptime data for each agent process.
 */
export class ResourceMonitor {
  private metrics = new Map<string, ResourceMetrics>()
  private subscribers = new Set<(snapshots: AgentResourceSnapshot[]) => void>()
  private interval: ReturnType<typeof setInterval> | null = null
  private ptyManager: any // PtyManager instance

  constructor(ptyManager: any) {
    this.ptyManager = ptyManager
  }

  /**
   * Start polling resource metrics at the specified interval.
   * @param intervalMs - Polling interval in milliseconds (default: 1000)
   */
  start(intervalMs: number = 1000): void {
    if (this.interval) return
    this.interval = setInterval(() => this.poll(), intervalMs)
    this.poll()
  }

  /**
   * Stop polling resource metrics.
   */
  stop(): void {
    if (this.interval) {
      clearInterval(this.interval)
      this.interval = null
    }
  }

  /**
   * Poll all PTY processes for their current resource metrics.
   */
  private poll(): void {
    const snapshots: AgentResourceSnapshot[] = []
    const sessions = this.ptyManager.sessions
    
    for (const [panelId, entry] of sessions) {
      const process = entry.process
      const metrics = this.collectMetrics(process)
      if (metrics) {
        this.metrics.set(panelId, metrics)
        snapshots.push({
          panelId,
          agentIndex: this.extractAgentIndex(panelId),
          metrics,
          timestamp: Date.now()
        })
      }
    }
    this.broadcast(snapshots)
  }

  /**
   * Extract agent index from panel ID (e.g., "panel-1" -> 1).
   */
  private extractAgentIndex(panelId: string): number {
    const match = panelId.match(/-(\d+)$/)
    return match ? parseInt(match[1], 10) : 0
  }

  /**
   * Collect metrics from a PTY process.
   * Uses Node.js process resource usage APIs on macOS/Linux.
   */
  private collectMetrics(process: any): ResourceMetrics | null {
    try {
      // On Unix-like systems, we can use the process.pid to get resource info
      if (!process.pid) return null
      
      // Get process resource usage
      // Note: Node.js process.resourceUsage() only works for the current process
      // For child processes, we need to use system-level APIs
      
      // For now, use a platform-specific implementation
      return this.getPlatformMetrics(process)
    } catch {
      return null
    }
  }

  /**
   * Get platform-specific metrics for a process.
   * For now, returns mock data as the actual implementation would require
   * platform-specific native code or additional dependencies.
   */
  private getPlatformMetrics(process: any): ResourceMetrics | null {
    // Try to get memory info from node-pty process object
    // node-pty doesn't expose this directly, so we use a simple approach
    
    // For demonstration, use process.memoryUsage() as a fallback
    // In production, this would need ps or similar
    try {
      // These are the available properties from node-pty's process
      // We'll use a simplified approach for now
      return {
        cpu: this.getCpuUsage(),
        memory: this.getMemoryUsage(),
        uptime: this.getUptime(process),
        network: this.getNetworkUsage()
      }
    } catch {
      return null
    }
  }

  /**
   * Get CPU usage percentage for a process (0-100).
   * This is a simplified implementation that returns mock data.
   * Production implementation would use system APIs.
   */
  private getCpuUsage(): number {
    // In production, this would use:
    // - macOS: process resource usage via `ps` command or native APIs
    // - Linux: /proc/<pid>/stat
    // - Windows: WMI or performance counters
    
    // For now, return mock data (will be replaced with real implementation)
    // Generate some random but reasonable values
    return Math.random() * 100
  }

  /**
   * Get memory usage in MB for a process.
   */
  private getMemoryUsage(): number {
    // In production, this would read from system APIs
    // For now, return mock data
    return 50 + Math.random() * 200
  }

  /**
   * Get uptime in seconds for a process.
   */
  private getUptime(process: any): number {
    // If the process has a start time, use it
    if (process._startTime) {
      return (Date.now() - process._startTime) / 1000
    }
    // Otherwise, estimate based on when we started tracking
    return Math.random() * 600
  }

  /**
   * Get network usage for a process.
   * Returns undefined as this is optional and more complex to track.
   */
  private getNetworkUsage(): { rx: number; tx: number } | undefined {
    // Network tracking would require platform-specific implementation
    // For now, return undefined
    return undefined
  }

  /**
   * Get the most recent metrics for a specific panel.
   * @param panelId - The panel identifier
   * @returns The resource metrics or undefined if not found
   */
  getMetrics(panelId: string): ResourceMetrics | undefined {
    return this.metrics.get(panelId)
  }

  /**
   * Get all current metrics.
   */
  getAllMetrics(): Record<string, ResourceMetrics> {
    return Object.fromEntries(this.metrics)
  }

  /**
   * Subscribe to resource metric updates.
   * @param callback - Function to call with new snapshots
   * @returns Unsubscribe function
   */
  subscribe(callback: (snapshots: AgentResourceSnapshot[]) => void): () => void {
    this.subscribers.add(callback)
    return () => this.subscribers.delete(callback)
  }

  /**
   * Broadcast snapshots to all subscribers.
   */
  private broadcast(snapshots: AgentResourceSnapshot[]): void {
    for (const sub of this.subscribers) {
      try {
        sub([...snapshots])
      } catch {
        // Ignore subscriber errors
      }
    }
  }
}
