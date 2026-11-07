import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { HStack, StackItem, StatusDot, Text, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import IconButton from './ui/animated-icon-button'
import { Icons } from '../lib/icons'
const { ArrowUpRight, Send, Square, ChevronDown, ChevronUp, Minus } = Icons
import BroadcastDeck from './BroadcastDeck'
import SkillsBar from './SkillPicker'
import OrchestratorSetup,{OrchestratorControl} from './OrchestratorSetup'
import {useOrchestrator} from '../lib/orchestrator'
import { selectRunTask, useAutomation, useRun } from '../lib/automation'
import { useSessions, runtimeLabel } from '../lib/sessions'
import { useWorkspace } from '../lib/workspace'
import { connectedProviders } from '../lib/providers'
import { missionMention, parseMissionCommand, selectMissionTargets } from '../lib/mission-command'
import { readSetting, saveSetting } from '../lib/storage'
import type { RunIntent, RunTarget, SwarmRun } from '../../shared/bridge'
import { AUTOMATED_HARNESSES } from '../../shared/orchestrator-options'

const activeRun = (run: SwarmRun | null) =>
  Boolean(run && ['planning', 'running', 'reviewing', 'paused', 'awaiting_approval'].includes(run.status))

const INTENTS = ['plan', 'build', 'fix', 'review', 'ship'] as const

export default function CommandDeck({
  onAssignments,onOpenHarness
}: {
  onAssignments(run: SwarmRun): void
  onOpenHarness?(command:string):void
}) {
  const [mode, setMode] = useState<'Task' | 'Broadcast'>('Task')
  const [prompt, setPrompt] = useState(() => readSetting<string>('masterPrompt', ''))
  const [intent, setIntent] = useState<RunIntent>('build')
  const [busy, setBusy] = useState(false)
  const [expandedRun, setExpandedRun] = useState<string | null>(null)
  const [minimized, setMinimized] = useState(false)
  const [setupOrchestrator,setSetupOrchestrator]=useState(false)
  const orchestrator=useOrchestrator()
  const input = useRef<HTMLTextAreaElement | null>(null)
  const prefs = useAutomation()
  const run = useRun()
  const sessions = useSessions()
  const { directory, notify } = useWorkspace()

  const targets: RunTarget[] = [
    ...sessions
      .filter(item => item.preset !== 'custom' && AUTOMATED_HARNESSES.some(harness => harness === item.preset) && orchestrator.scan.scan?.agents.some(agent => agent.command === item.preset))
      .map(item => ({
        id: item.id,
        name: `${item.name} · ${runtimeLabel(item.preset)}`,
        mention: missionMention(item.name),
        harness: item.preset,
        model: item.model,
        panelId: item.panel
      }))
  ]

  const parsed = useMemo(() => {
    try {
      return { value: parseMissionCommand(prompt, targets, intent), error: '' }
    } catch (error) {
      return { value: { prompt: '', targetIds: [] }, error: String(error) }
    }
  }, [prompt, targets, intent])

  const running = activeRun(run)
  const collapsed = minimized || (running && expandedRun !== run?.id)
  const canRun = Boolean(window.swarm && orchestrator.ready && directory && targets.length && parsed.value.prompt.trim() && !parsed.error)
  const canSteer = Boolean(window.swarm && parsed.value.prompt.trim() && !parsed.error && run?.status !== 'awaiting_approval')
  const eligibleTargets = selectMissionTargets(targets, parsed.value.targetIds)

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        saveSetting('masterPrompt', prompt)
      } catch (error) {
        notify(String(error), 'error')
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [prompt])

  const assignmentKey = run?.tasks.map(task => `${task.id}:${task.targetId}:${task.status}`).join('|')
  useEffect(() => {
    if (run?.tasks.length) onAssignments(run)
  }, [run?.id, assignmentKey])

  useEffect(() => {
    const focus = () => {
      setMinimized(false)
      setMode('Task')
      setExpandedRun(run?.id ?? null)
      requestAnimationFrame(() => input.current?.focus())
    }
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k' || event.defaultPrevented) return
      if (event.shiftKey) return
      event.preventDefault()
      event.stopPropagation()
      focus()
    }
    window.addEventListener('swarm:mission-focus', focus)
    window.addEventListener('keydown', shortcut, true)
    return () => {
      window.removeEventListener('swarm:mission-focus', focus)
      window.removeEventListener('keydown', shortcut, true)
    }
  }, [run?.id])

  async function start(): Promise<void> {
    if (!canRun || !window.swarm || !directory) return
    setBusy(true)
    try {
      saveSetting('masterPrompt', prompt)
      const id = await window.swarm.runs.start({
        prompt: parsed.value.prompt,
        intent: parsed.value.intent,
        cwd: directory,
        targets: eligibleTargets,
        providerIds: connectedProviders(),
        skillIds: prefs.skillIds,
        coordinator: prefs.coordinator,
        model: prefs.model,
        concurrency: prefs.concurrency,
        retries: prefs.retries,
        timeoutMinutes: prefs.timeoutMinutes,
        reviewPlan: false
      })
      selectRunTask(id)
      setPrompt('')
      setExpandedRun(null)
    } catch (error) {
      notify(String(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function steer(): Promise<void> {
    if (!run || !window.swarm || !parsed.value.prompt.trim() || parsed.error) return
    setBusy(true)
    try {
      await window.swarm.runs.steer(run.id, parsed.value.prompt)
      setPrompt('')
      notify('Steering queued for next tasks.')
    } catch (error) {
      notify(String(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  function submit(): void {
    if (busy || run?.status === 'awaiting_approval') return
    if (running) void steer()
    else void start()
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): void {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Tab' && event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      event.stopPropagation()
      if (!running && !busy) setIntent(current => INTENTS[(INTENTS.indexOf(current) + (event.shiftKey ? INTENTS.length - 1 : 1)) % INTENTS.length])
      return
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      submit()
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      input.current?.blur()
    }
  }

  function toggleTarget(target: RunTarget): void {
    const mention = `@${target.mention ?? missionMention(target.name)}`
    setPrompt(current => {
      const parts = current.split(/(\s+)/)
      const index = parts.findIndex(part => part.toLowerCase() === mention.toLowerCase())
      if (index >= 0) {
        parts.splice(index, 1)
        return parts.join('').replace(/[ \t]+/g, ' ').trim()
      }
      const base = current.trimEnd()
      return `${base}${base ? ' ' : ''}${mention} `
    })
    requestAnimationFrame(() => input.current?.focus())
  }

  function routeToAll(): void {
    setPrompt(current => current.replace(/(^|\s)@[\w.-]+(?=\s|$)/g, '$1').replace(/[ \t]+/g, ' ').trim())
    requestAnimationFrame(() => input.current?.focus())
  }

  async function control(action: 'pause' | 'resume' | 'cancel' | 'approve'): Promise<void> {
    if (!run || !window.swarm || busy) return
    setBusy(true)
    try {
      await window.swarm.runs[action](run.id)
    } catch (error) {
      notify(String(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  function minimize(): void {
    setMinimized(true)
    requestAnimationFrame(() => document.getElementById('mission-composer-restore')?.focus())
  }

  function restore(): void {
    setMinimized(false)
    setExpandedRun(run?.id ?? null)
    requestAnimationFrame(() => document.getElementById('mission-composer-minimize')?.focus())
  }

  const emptyHint = !window.swarm
    ? 'Tasks run in the desktop app.'
    : !orchestrator.ready
      ? orchestrator.loading ? 'Checking your orchestrator connections…' : 'Set up an orchestrator to plan and delegate your tasks.'
    : !directory
      ? 'Choose a project in the header to start a task.'
      : !targets.length
        ? 'Add an agent with an installed headless CLI to delegate this task.'
        : !parsed.value.prompt.trim()
          ? 'Add a brief, then launch. Use @agent-name to route directly.'
          : 'Use @agent-name to choose specific agents.'
  const taskError = parsed.error || (run?.status === 'failed' ? run.error : '')

  return (
    <VStack
      data-spring-photo="composer"
      data-mission-deck
      data-composer-collapsed={collapsed}
      className="mission-composer"
      gap={2}
      paddingInline={3}
      paddingBlock={2}
      style={{ maxWidth: 'none', marginInline: 0, width: '100%', position: 'relative', isolation: 'isolate' }}
    >
      {minimized && !running && <HStack gap={2} vAlign="center">
        <Text type="label" color="secondary">Tasking</Text>
        <StackItem size="fill" />
        <Button id="mission-composer-restore" label="Show tasking" icon={<ChevronDown />} size="sm" variant="ghost" aria-expanded={false} aria-controls="mission-composer-body" onClick={restore} />
      </HStack>}
      {running && run && <HStack data-run-strip gap={2} vAlign="center" aria-label="Active run">
        <StatusDot variant={run.status === 'paused' || run.status === 'awaiting_approval' ? 'warning' : 'success'} label={`Run ${run.status.replaceAll('_', ' ')}`} />
        <Text weight="medium">{run.status === 'awaiting_approval' ? 'Approval needed' : run.status === 'paused' ? 'Paused' : run.status === 'reviewing' ? 'Reviewing' : run.status === 'planning' ? 'Planning' : 'Working'}</Text>
        <Text data-run-brief type="supporting" color="secondary">{run.prompt}</Text>
        <StackItem size="fill" />
        <Text type="supporting" color="secondary">{run.tasks.filter(task => task.status === 'completed').length}/{run.tasks.length} done</Text>
        {run.status === 'awaiting_approval'
          ? <Button label="Review plan" size="sm" variant="ghost" onClick={() => selectRunTask(run.id)} />
          : <Button label={run.status === 'paused' ? 'Resume' : 'Pause'} size="sm" variant="ghost" onClick={() => void control(run.status === 'paused' ? 'resume' : 'pause')} isDisabled={busy} />}
        <Button label="Stop" icon={<Square />} size="sm" variant="ghost" onClick={() => void control('cancel')} isDisabled={busy} />
        <Button id="mission-composer-restore" data-composer-toggle label={collapsed ? 'Expand & steer' : 'Collapse'} icon={collapsed ? <ChevronDown /> : <ChevronUp />} size="sm" variant="secondary" aria-expanded={!collapsed} aria-controls="mission-composer-body" onClick={() => { if (collapsed) restore(); else minimize() }} />
      </HStack>}
      <VStack id="mission-composer-body" gap={2} hidden={collapsed} style={{ display: collapsed ? 'none' : undefined }}>
      <HStack className="mission-composer-head" vAlign="center" gap={2}>
        <Text className="mission-composer-kicker" type="label">{running ? 'STEER RUN' : 'TASKING'}</Text>
        <StackItem size="fill" />
        <OrchestratorControl catalog={orchestrator} onSetup={()=>setSetupOrchestrator(true)} compact/>
        <HStack className="mission-mode-switch" role="group" aria-label="Task or message" gap={1}>
          <Button data-mission-mode="task" label="Task" size="sm" variant={mode === 'Task' ? 'secondary' : 'ghost'} aria-pressed={mode === 'Task'} onClick={() => setMode('Task')} />
          <Button data-mission-mode="broadcast" label="Message" size="sm" variant={mode === 'Broadcast' ? 'secondary' : 'ghost'} aria-pressed={mode === 'Broadcast'} onClick={() => setMode('Broadcast')} />
        </HStack>
        <IconButton id="mission-composer-minimize" label="Minimize tasking" icon={<Minus />} size="sm" variant="ghost" aria-expanded={!collapsed} aria-controls="mission-composer-body" onClick={minimize} />
      </HStack>

      {mode === 'Broadcast' ? (
        <VStack className="mission-broadcast-panel"><BroadcastDeck /></VStack>
      ) : (
        <>
          <HStack className="mission-editor-row" vAlign="center" gap={2}>
          <VStack className="mission-brief-field" style={{flex:1}}>
            <textarea
              ref={input}
              aria-label="Task instructions"
              aria-describedby={running ? 'mission-instructions-hint' : 'mission-instructions-hint mission-mode-hint'}
              aria-keyshortcuts="Control+Tab Control+Shift+Tab"
              rows={1}
              maxLength={32000}
              value={prompt}
              onChange={event => setPrompt(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder={running ? 'Describe the next direction for this run…' : 'Describe the task. Add constraints or @mention an agent…'}
            />
          </VStack>

            <Text id="mission-instructions-hint" className="sr-only">{running ? '⌘ / Ctrl + Enter to steer' : '⌘ / Ctrl + Enter to launch'}</Text>
            <Button
              data-mission-submit
              label={running ? 'Queue update' : 'Run task'}
              icon={running ? <Send /> : <ArrowUpRight />}
              variant="primary"
              size="md"
              isLoading={busy}
              isDisabled={busy || (running ? !canSteer : !canRun)}
              onClick={submit}
            />
          </HStack>
          {!running && <SkillsBar />}
          {!running && <HStack gap={2} vAlign="center">
            <Text type="label" role="status" aria-label="Current task mode" aria-atomic="true" data-mission-current-intent={intent}>{intent[0].toUpperCase() + intent.slice(1)}</Text>
            <Text id="mission-mode-hint" type="supporting" color="secondary">Ctrl+Tab to change mode</Text>
          </HStack>}
          {!running && targets.length > 0 && <HStack className="mission-routing-row" vAlign="center" gap={2} wrap="nowrap" aria-label="Agents">
            <Text className="mission-row-label" type="label">SEND TO</Text>
            <HStack className="mission-target-list" gap={1}>
              <Button data-mission-target="all" label="All agents" size="sm" variant={parsed.value.targetIds.length ? 'ghost' : 'secondary'} aria-pressed={parsed.value.targetIds.length === 0} onClick={routeToAll} />
              {targets.map(target => {
                const label = target.name.split(' · ')[0]
                return <Button key={target.id} data-mission-target={target.id} label={label} size="sm" variant={parsed.value.targetIds.includes(target.id) ? 'secondary' : 'ghost'} aria-label={`Route to ${label}`} aria-pressed={parsed.value.targetIds.includes(target.id)} onClick={() => toggleTarget(target)} />
              })}
            </HStack>
          </HStack>}
          {(taskError || !orchestrator.ready || !directory || !targets.length) && <HStack className="mission-feedback" vAlign="center" gap={2}>
            <StatusDot variant={taskError?'warning':'neutral'} label={taskError?'Task needs attention':'Task guidance'}/>
            {taskError ? (
              <Text role="alert" className="mission-validation" maxLines={2}>{taskError}</Text>
            ) : (
              <Text type="supporting" color="secondary">{emptyHint}</Text>
            )}
          </HStack>}
        </>
      )}
      </VStack>
      {setupOrchestrator&&<OrchestratorSetup catalog={orchestrator} onClose={()=>setSetupOrchestrator(false)} onOpenHarness={onOpenHarness}/>}
    </VStack>
  )
}
