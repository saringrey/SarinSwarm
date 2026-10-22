import { useMemo } from 'react'
import { HStack, StackItem, StatusDot, Text, VStack } from '@astryxdesign/core'
import IconButton from './ui/animated-icon-button'
import { Icons } from '../lib/icons'
import { isRunning, useSessions } from '../lib/sessions'
import { useRun, useRunHistory, useRunSelection } from '../lib/automation'
import type { Project } from '../lib/projects'
import type { SwarmRun } from '../../shared/bridge'
import './CommandCenter.css'

const { PanelLeft, PanelRight, Palette } = Icons
const runningRun = (status: string) => ['planning', 'running', 'reviewing', 'paused', 'awaiting_approval'].includes(status)
const statusVariant = (status: string): 'success' | 'warning' | 'error' | 'neutral' => {
  if (status === 'completed') return 'success'
  if (status === 'failed') return 'error'
  if (status === 'running' || status === 'reviewing') return 'success'
  if (status === 'paused' || status === 'planning' || status === 'awaiting_approval') return 'warning'
  return 'neutral'
}
const runName = (prompt: string) => prompt.length > 54 ? `${prompt.slice(0, 52).trimEnd()}…` : prompt || 'Mission'

export default function CommandCenter({ project, panelCount, info, onToggleSidebar, onCustomize, onToggleInfo }: {
  project: Project | null
  panelCount: number
  info: boolean
  onToggleSidebar(): void
  onCustomize(): void
  onToggleInfo(): void
}) {
  const agents = useSessions()
  const current = useRun()
  const history = useRunHistory()
  const selection = useRunSelection()
  const run = useMemo<SwarmRun | null>(() => {
    if (selection?.runId) return history.find(item => item.id === selection.runId) ?? current
    return current ?? [...history].sort((a, b) => b.startedAt - a.startedAt)[0] ?? null
  }, [selection?.runId, history, current])
  const liveAgents = agents.filter(isRunning).length
  const startingAgents = agents.filter(agent => agent.state === 'starting').length
  const tasks = run?.tasks ?? []
  const completed = tasks.filter(task => task.status === 'completed').length
  const failed = tasks.filter(task => task.status === 'failed').length
  const cancelled = tasks.filter(task => task.status === 'cancelled').length
  const remaining = tasks.filter(task => ['queued', 'running', 'paused'].includes(task.status)).length
  const finished = completed + failed + cancelled
  const progress = tasks.length ? Math.round(finished / tasks.length * 100) : 0
  const hasLiveWork = agents.some(agent => isRunning(agent) || agent.state === 'starting') || Boolean(run && runningRun(run.status))
  const headlineStatus = current && runningRun(current.status) ? current.status.replaceAll('_', ' ') : liveAgents ? `${liveAgents} agents live` : run?.status.replaceAll('_', ' ') ?? 'ready'

  return <VStack as="section" aria-label="Swarm command center" data-command-center className="command-center">
    <HStack gap={3} vAlign="center" className="cc-heading-row" data-workspace-toolbar>
      <IconButton label="Toggle sidebar" variant="ghost" icon={<PanelLeft />} onClick={onToggleSidebar} />
      <VStack gap={0} className="cc-heading-copy">
        <Text className="cc-kicker" type="label">SWARM COMMAND CENTER</Text>
        <span className="cc-project-path" title={project?.path ?? undefined}><Text className="cc-project" type="supporting">{project?.name ?? 'No project'} · {panelCount} panes</Text></span>
      </VStack>
      <StackItem size="fill" />
      <HStack gap={2} vAlign="center" className="cc-runtime-status">
        <span className={`cc-live-indicator${hasLiveWork ? ' live' : ''}`} aria-hidden="true" />
        <Text className="cc-status-value">{headlineStatus}</Text>
      </HStack>
      <IconButton label="Agents customization" size="sm" variant="ghost" icon={<Palette />} onClick={onCustomize} />
      <IconButton label="Toggle info sidebar" size="sm" variant="ghost" icon={<PanelRight />} aria-expanded={info} onClick={onToggleInfo} />
    </HStack>

    <HStack as="section" aria-label="Live metrics" className="cc-metrics">
      <Metric label="Live agents" value={`${liveAgents}/${agents.length}`} detail={startingAgents ? `${startingAgents} starting` : 'processes'} />
      <Metric label="Tasks done" value={`${completed}/${tasks.length}`} detail={failed ? `${failed} failed` : run ? `${remaining} remaining` : 'no run'} />
      <Metric label="Failed" value={String(failed)} detail={failed ? 'needs attention' : 'tasks'} alert={failed > 0} />
      <Metric label="Runs" value={String(history.length)} detail="history" />
    </HStack>

    <VStack as="section" aria-label="Current dispatch" className="cc-dispatch-summary">
      <HStack gap={2} vAlign="center" className="cc-dispatch-head">
        <Text className="cc-dispatch-label" type="label">DISPATCH</Text>
        <span className="cc-divider-dot" aria-hidden="true" />
        <span className="cc-dispatch-prompt-wrap" title={run?.prompt}>
          <Text className="cc-run-prompt" type="supporting">{run ? runName(run.prompt) : liveAgents ? `${liveAgents} agents active` : agents.length ? 'Agents ready' : 'No active dispatch'}</Text>
        </span>
        <StackItem size="fill" />
        {run && <HStack gap={1.5} vAlign="center" className="cc-dispatch-state">
          <StatusDot variant={statusVariant(run.status)} label={`Run ${run.status}`} />
          <Text className="cc-dispatch-count" type="supporting">{finished}/{tasks.length}</Text>
        </HStack>}
      </HStack>
      {run && tasks.length > 0 && <div className="cc-dispatch-track" role="progressbar" aria-label="Dispatch completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
        <span style={{ width: `${progress}%` }} />
      </div>}
    </VStack>
  </VStack>
}

function Metric({ label, value, detail, alert = false }: { label: string; value: string; detail: string; alert?: boolean }) {
  return <VStack as="div" className={`cc-metric${alert ? ' alert' : ''}`} aria-label={`${label}: ${value} ${detail}`}>
    <Text className="cc-metric-label" type="label">{label}</Text>
    <HStack gap={1.5} vAlign="center"><Text className="cc-metric-value">{value}</Text><Text className="cc-metric-detail" type="supporting">{detail}</Text></HStack>
  </VStack>
}
