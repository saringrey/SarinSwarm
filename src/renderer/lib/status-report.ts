import { useEffect, useRef } from 'react'
import { agentStatus, runtimeLabel, type AgentSession } from './sessions'
import type { SwarmRun } from '../../shared/bridge'
import type { StatusReport } from '../../shared/status'

/** Keeps the menu bar, Dock badge and notifications in step with the agents. Sends only on change. */
export function useStatusReport(agents: AgentSession[], run: SwarmRun | null, notifications: boolean, menuBar: boolean): void {
  const last = useRef('')
  useEffect(() => {
    if (!window.swarm) return
    const report: StatusReport = {
      agents: agents.map(agent => ({ id: agent.id, panel: agent.panel, label: `${String(agent.number).padStart(2, '0')} ${agent.name && !/^Agent \d+$/.test(agent.name) ? agent.name : runtimeLabel(agent.preset)}`, status: agentStatus(agent, run).label })),
      run: run && !['completed', 'failed', 'cancelled'].includes(run.status) ? { id: run.id, status: run.status } : null,
      notifications, menuBar
    }
    const key = JSON.stringify(report)
    if (key === last.current) return
    last.current = key
    window.swarm.app.reportStatus(report)
  }, [agents, run, notifications, menuBar])
}
