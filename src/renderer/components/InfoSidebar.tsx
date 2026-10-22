import { useEffect, useState } from 'react'
import { Button, Collapsible, HStack, IconButton, List, ListItem, Selector, StackItem, StatusDot, Text, VStack } from '@astryxdesign/core'
import { Icons } from '../lib/icons'
const { ArrowRight, Pause, Play, SlidersHorizontal, Square, Workflow, X } = Icons
import { isRunning, runtimeLabel, stateLabel, sessions, useFocusedSession, useSessions } from '../lib/sessions'
import { clearRunSelection, selectRunTask, useHistoryError, useMirroredWindows, useRun, useRunHistory, useRunSelection } from '../lib/automation'
import { useWorkspace } from '../lib/workspace'
import { TaskDetails } from './WorkflowPane'
import type { Project } from '../lib/projects'

const taskFilters = ['open', 'failed', 'completed', 'all'] as const
const activeRun = (status: string) => ['planning', 'running', 'reviewing', 'paused', 'awaiting_approval'].includes(status)
const taskStatus = (status: string) => ['queued', 'running', 'paused', 'failed'].includes(status)
const formatDuration = (milliseconds: number) => {
  const total = Math.max(0, Math.floor(milliseconds / 1000))
  if (total < 60) return `${total}s`
  if (total < 3600) return `${Math.floor(total / 60)}m ${total % 60}s`
  return `${Math.floor(total / 3600)}h ${Math.floor(total % 3600 / 60)}m`
}
const runName = (prompt: string) => prompt.length > 38 ? `${prompt.slice(0, 36).trimEnd()}…` : prompt || 'Task'

export default function InfoSidebar({ project, onClose, onSettings, onReveal, onRevealNative, onAddAgent, onInspectTask }: {
  project: Project | null
  onClose(): void
  onSettings(): void
  onReveal(panelId: string): boolean
  onRevealNative(windowId: number): void
  onAddAgent(): void
  onInspectTask?(runId: string, taskId: string): void
}) {
  const focused = useFocusedSession(), agents = useSessions(), current = useRun()
  const history = useRunHistory(), historyError = useHistoryError(), selection = useRunSelection(), mirrors = useMirroredWindows()
  const run = history.find(item => item.id === selection?.runId) ?? current
  const task = run?.tasks.find(item => item.id === selection?.taskId)
  const owner = task && run?.targets.find(item => item.id === task.targetId)
  const { notify } = useWorkspace()
  const [filter, setFilter] = useState<typeof taskFilters[number]>('open')
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const hasLiveAgents = agents.some(agent => isRunning(agent) || agent.state === 'starting')
  useEffect(() => {
    if (!hasLiveAgents) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [hasLiveAgents])

  const tasks = run?.tasks ?? []
  const feedEvents = [...(run?.events ?? [])].slice(-14).reverse()
  const openTasks = tasks.filter(item => taskStatus(item.status))
  const failed = tasks.filter(item => item.status === 'failed').length
  const completed = tasks.filter(item => item.status === 'completed').length
  const visibleTasks = tasks.filter(item => filter === 'all' || (filter === 'open' ? taskStatus(item.status) : item.status === filter))
  const runActive = !!run && activeRun(run.status)
  const currentHistory = [...history].sort((a, b) => b.startedAt - a.startedAt)
  const historyOptions = currentHistory.map(item => ({ value: item.id, label: runName(item.prompt) }))

  function revealAgent(id: string, panel: string): void {
    clearRunSelection()
    sessions.focus(id)
    if (!onReveal(panel)) notify('Agent pane is no longer open.', 'error')
  }
  function inspectTask(runId: string, taskId: string): void {
    selectRunTask(runId, taskId)
    onInspectTask?.(runId, taskId)
  }
  function revealOwner(): void {
    if (owner?.windowId !== undefined) { onRevealNative(owner.windowId); return }
    if (owner?.panelId && !onReveal(owner.panelId)) notify('Agent pane is no longer open.', 'error')
  }
  async function control(action: 'pause' | 'resume' | 'cancel' | 'approve'): Promise<void> {
    if (!run || !window.swarm || busy) return
    setBusy(true)
    try { await window.swarm.runs[action](run.id) }
    catch (error) { notify(String(error), 'error') }
    finally { setBusy(false) }
  }
  function showMission(): void { clearRunSelection(); window.dispatchEvent(new Event('swarm:mission-focus')) }

  return <VStack as="aside" aria-label="Activity" height="100%" className="info-sidebar">
    <HStack paddingInline={3} gap={2} vAlign="center" className="info-head">
      <Workflow aria-hidden="true" /><Text weight="semibold">Live Terminal</Text><StackItem size="fill" />
      <IconButton size="sm" label="Close activity" icon={<X />} variant="ghost" onClick={onClose} />
    </HStack>
    <StackItem size="fill" isScrollable>
      <VStack gap={3} padding={3} className="info-body">
        <VStack as="section" gap={1} aria-label="Recorded run events" className="cc-event-feed" data-recorded-events>
          <HStack gap={2} vAlign="center" className="cc-event-head"><Text className="cc-event-label" type="label">EVENT STREAM</Text><StackItem size="fill" /><Text className="cc-event-label" type="supporting">{feedEvents.length}</Text></HStack>
          <VStack aria-label="Run event entries" className="cc-event-lines">
            {feedEvents.length ? feedEvents.map((event, index) => <HStack key={`${event.at}:${event.type}:${index}`} className="cc-event-row" vAlign="start">
              <Text className="cc-event-time" type="supporting">{new Date(event.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</Text>
              <Text className="cc-event-type" type="supporting">{event.type}</Text>
              <Text className="cc-event-message" maxLines={2}>{event.message}</Text>
            </HStack>) : <Text className="cc-event-empty" type="supporting">No recorded events</Text>}
          </VStack>
        </VStack>
        <Collapsible trigger={`Agents · ${agents.length}`} defaultIsOpen>
          <VStack as="section" gap={1} paddingBlockStart={2} aria-label="Agents">
            {agents.map(agent => {
              const target = current?.targets.find(item => item.panelId === agent.panel || item.id === agent.id)
              const assignment = target ? current?.tasks.find(item => item.targetId === target.id && item.status === 'running') : undefined
              const alert = agent.state === 'error' || (agent.state === 'exited' && agent.exitCode !== undefined && agent.exitCode !== 0)
              const status = alert ? stateLabel(agent.state, agent.exitCode) : agent.state === 'active' ? 'Running' : agent.state === 'idle' ? 'Quiet' : stateLabel(agent.state, agent.exitCode)
              const variant = alert ? 'error' : agent.state === 'active' ? 'success' : agent.state === 'starting' || agent.state === 'idle' ? 'warning' : 'neutral'
              const brief = assignment?.title ?? agent.task
const telemetry = agent.pid != null && agent.startedAt != null
  ? `PTY ${agent.pid} · ${formatDuration((agent.endedAt ?? now) - agent.startedAt)}`
  : agent.state === 'starting' ? 'Starting…' : alert ? 'Launch failed' : ''
              return <Button key={agent.id} label={agent.name} variant="ghost" width="100%" className="info-agent" data-agent-id={agent.id} data-agent-panel={agent.panel} data-agent-state={agent.state} data-agent-pid={agent.pid ?? ''} data-agent-output-chars={agent.outputChars ?? 0} aria-pressed={focused?.id === agent.id && !selection} onClick={() => revealAgent(agent.id, agent.panel)}>
                <VStack gap={0.5} width="100%" className="info-agent-copy">
                  <HStack gap={1.5} vAlign="center"><StatusDot variant={variant} label={`${agent.name}: ${status}`} /><Text className="info-agent-name" weight="medium">{agent.name}</Text><StackItem size="fill" /><Text className={`info-state ${agent.state}`} type="supporting">{status}</Text></HStack>
                  <Text className="info-agent-meta" type="supporting">{runtimeLabel(agent.preset)}{agent.model ? ` · ${agent.model}` : ''}</Text>
                  {brief && <Text className="info-agent-task" type="supporting" maxLines={1}>{brief}</Text>}
                  {telemetry && <Text className={`info-agent-telemetry ${agent.state}`} type="supporting"><span title={telemetry}>{telemetry}</span></Text>}
                </VStack>
              </Button>
            })}
            {!agents.length && <Button label="Add agent" size="sm" variant="ghost" icon={<ArrowRight />} onClick={onAddAgent} />}
          </VStack>
        </Collapsible>

        <VStack as="section" gap={2} aria-label="Run activity" className="info-section">
          <HStack gap={2} vAlign="center">
            <Text type="label">Run</Text><StackItem size="fill" />
            {currentHistory.length > 1 && run && <Selector label="Run history" isLabelHidden size="sm" variant="ghost" value={run.id} onChange={id => selectRunTask(id)} options={historyOptions} />}
            {run && <HStack gap={1} vAlign="center"><StatusDot variant={run.status === 'failed' ? 'error' : run.status === 'completed' ? 'success' : run.status === 'paused' || run.status === 'awaiting_approval' ? 'warning' : 'neutral'} label={run.status} /><Text className="info-run-status">{run.status.replaceAll('_', ' ')}</Text></HStack>}
          </HStack>
          {run ? <VStack gap={1.5} className="info-run-card">
            <Text className="info-run-title" weight="medium" maxLines={2}>{runName(run.prompt)}</Text>
            <div className="info-progress-track" role="progressbar" aria-label="Run completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={tasks.length ? Math.round((completed + failed + tasks.filter(item => item.status === 'cancelled').length) / tasks.length * 100) : 0}><span style={{ width: `${tasks.length ? Math.round((completed + failed + tasks.filter(item => item.status === 'cancelled').length) / tasks.length * 100) : 0}%` }} /></div>
            <HStack gap={2} className="info-run-meta"><Text type="supporting">{completed}/{tasks.length} done</Text>{openTasks.length > 0 && <Text type="supporting">{openTasks.length} open</Text>}{failed > 0 && <Text type="supporting" className="info-failed-count">{failed} failed</Text>}</HStack>
            {(run.error || run.persistenceError) && <Text role="alert" className="info-run-error">{run.error || run.persistenceError}</Text>}
            {run.summary && !runActive && <Text className="info-run-summary" type="supporting" maxLines={2}>{run.summary}</Text>}
            {runActive && <HStack gap={1.5} className="info-run-actions">
              {run.status === 'awaiting_approval' ? <Button label="Approve" size="sm" isDisabled={busy} onClick={() => void control('approve')} /> : run.status === 'paused' ? <IconButton label="Resume run" size="sm" icon={<Play />} variant="ghost" isDisabled={busy} onClick={() => void control('resume')} /> : <IconButton label="Pause run" size="sm" icon={<Pause />} variant="ghost" isDisabled={busy} onClick={() => void control('pause')} />}
              <IconButton label="Stop run" size="sm" icon={<Square />} variant="ghost" isDisabled={busy} onClick={() => void control('cancel')} />
            </HStack>}
          </VStack> : <HStack gap={2} className="info-empty"><Text type="supporting">No run yet</Text><StackItem size="fill" /><Button label="Run task" size="sm" variant="ghost" onClick={showMission} /></HStack>}
          {historyError && <Text role="alert" className="info-run-error">{historyError}</Text>}
        </VStack>

        {run ? task ? <VStack as="section" gap={2} aria-label="Selected task inspector" className="info-section">
          <HStack gap={2}><Text type="label">Task</Text><StackItem size="fill" /><Button label="All tasks" size="sm" variant="ghost" onClick={() => selectRunTask(run.id)} /></HStack>
          {(owner?.panelId || owner?.windowId !== undefined) && <Button label={owner?.windowId !== undefined ? 'Open app' : 'Open agent'} size="sm" variant="ghost" onClick={revealOwner} />}
          <TaskDetails key={`${run.id}:${task.id}`} run={run} task={task} onInspectTask={inspectTask} />
        </VStack> : <VStack as="section" gap={2} aria-label="Task board" className="info-section">
          <HStack gap={2} vAlign="center"><Text type="label">Tasks</Text><Text className="info-section-meta" type="supporting">{tasks.length}</Text><StackItem size="fill" />
            <Selector label="Task filter" isLabelHidden size="sm" variant="ghost" value={filter} onChange={value => setFilter(value as typeof taskFilters[number])} options={taskFilters.map(value => ({ value, label: `${value === 'open' ? 'Open' : value[0].toUpperCase() + value.slice(1)} · ${value === 'open' ? openTasks.length : value === 'failed' ? failed : value === 'completed' ? completed : tasks.length}` }))} />
          </HStack>
          <List density="compact" hasDividers>{visibleTasks.map(item => <ListItem key={item.id} label={item.title} description={`${item.role} · ${run?.targets.find(target => target.id === item.targetId)?.name ?? item.targetId}`} isSelected={selection?.taskId === item.id && selection.runId === run?.id} endContent={<StatusDot variant={item.status === 'failed' ? 'error' : item.status === 'completed' ? 'success' : item.status === 'paused' ? 'warning' : 'neutral'} label={item.status} />} onClick={() => run && inspectTask(run.id, item.id)} />)}</List>
          {!!tasks.length && !visibleTasks.length && <Text className="info-empty-copy" type="supporting">Nothing here</Text>}
        </VStack> : null}

        <Collapsible trigger="Workspace" defaultIsOpen={false}>
          <VStack gap={1} paddingBlockStart={1} aria-label="Workspace details" className="info-workspace-card">
            <Text weight="medium" maxLines={1}>{project?.name ?? 'Scratch'}</Text>
            <Text className="info-workspace-path" type="supporting"><span title={project?.path}>{project?.path ?? 'No project'}</span></Text>
            <Text type="supporting">{project?.agents.length ?? agents.length} agents · {mirrors.length} apps</Text>
          </VStack>
        </Collapsible>
      </VStack>
    </StackItem>
    <HStack gap={2} paddingInline={3} className="info-footer"><StackItem size="fill" /><Button label="Settings" size="sm" variant="ghost" icon={<SlidersHorizontal />} onClick={onSettings} /></HStack>
  </VStack>
}
