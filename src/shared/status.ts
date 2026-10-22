/** What the workspace tells the main process about its agents, for the menu bar, Dock badge and notifications. */
export interface AgentStatusReport { id: string; panel: string; label: string; status: string }
export interface StatusReport {
  agents: AgentStatusReport[]
  run: { id: string; status: string } | null
  notifications: boolean
  menuBar: boolean
}

/** Statuses worth interrupting you for when the window is in the background. */
export const NOTIFY_ON = ['Finished', 'Failed', 'Blocked', 'Needs approval', 'Needs review'] as const
/** Statuses that count toward the Dock badge: something is waiting on you. */
export const ATTENTION = ['Failed', 'Blocked', 'Needs approval', 'Needs review'] as const
export const WORKING = ['Working', 'Reviewing', 'Starting'] as const

export type TrayCommand = { kind: 'reveal'; panel: string } | { kind: 'run'; action: 'pause' | 'resume' | 'cancel'; id: string }

export function validStatusReport(value: unknown): value is StatusReport {
  if (!value || typeof value !== 'object') return false
  const report = value as StatusReport
  const text = (input: unknown, max: number) => typeof input === 'string' && input.length <= max
  return Array.isArray(report.agents) && report.agents.length <= 40
    && report.agents.every(agent => agent && text(agent.id, 200) && text(agent.panel, 200) && text(agent.label, 200) && text(agent.status, 60))
    && (report.run === null || (typeof report.run === 'object' && text(report.run.id, 64) && text(report.run.status, 40)))
    && typeof report.notifications === 'boolean' && typeof report.menuBar === 'boolean'
}
