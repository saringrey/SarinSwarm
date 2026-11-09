import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { HStack, StackItem, StatusDot, Text, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import IconButton from './ui/animated-icon-button'
import { Icons } from '../lib/icons'
const { ArrowUpRight, ArrowUp, MessageSquare, Send, Square, ChevronDown, ChevronUp } = Icons
import BroadcastDeck from './BroadcastDeck'
import AsciiFlower from './ui/ascii-flower'
import { usePreferences } from '../lib/preferences'
import { SlashSkills, skillSlug, slashMatches, toggleSkill, useSkills } from './SkillPicker'
import OrchestratorSetup,{OrchestratorPicker} from './OrchestratorSetup'
import {useOrchestrator} from '../lib/orchestrator'
import { selectRunTask, setAutomation, useAutomation, useRun } from '../lib/automation'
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
  const look = usePreferences()
  const { skills } = useSkills()
  const [caret, setCaret] = useState(0)
  const [slashIndex, setSlashIndex] = useState(0)
  const [slashClosed, setSlashClosed] = useState(false)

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
  const slashMatch = mode === 'Task' && !running && !slashClosed ? /(^|\s)\/([\w-]*)$/.exec(prompt.slice(0, caret)) : null
  const slashQuery = slashMatch?.[2] ?? ''
  const slashList = slashMatch ? slashMatches(skills, slashQuery) : []
  const chosenSkills = skills.filter(item => prefs.skillIds.includes(item.id))
  function pickSkill(skill: { id: string }): void {
    setAutomation({ skillIds: toggleSkill(skill.id, prefs.skillIds) })
    if (slashMatch) {
      const start = caret - slashQuery.length - 1
      const next = prompt.slice(0, start) + prompt.slice(caret).replace(/^ /, '')
      setPrompt(next); setCaret(start)
      requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(start, start) })
    }
    setSlashIndex(0)
  }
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
        effort: prefs.effort,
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
    if (slashMatch) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const count = Math.max(1, slashList.length)
        setSlashIndex(index => (index + (event.key === 'ArrowDown' ? 1 : count - 1)) % count)
        return
      }
      if ((event.key === 'Enter' && !event.metaKey && !event.ctrlKey) || event.key === 'Tab') {
        if (slashList[slashIndex]) { event.preventDefault(); pickSkill(slashList[slashIndex]); return }
      }
      if (event.key === 'Escape') { event.preventDefault(); setSlashClosed(true); return }
    }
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
      {look.flowerEnabled && <AsciiFlower />}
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
      {mode === 'Broadcast' ? (
        <VStack className="mission-broadcast-panel"><BroadcastDeck /></VStack>
      ) : (
        <VStack data-task-box gap={0}>
          <textarea
            ref={input}
            aria-label={running ? 'Steer the run' : 'Task instructions'}
            aria-describedby="mission-instructions-hint"
            rows={4}
            maxLength={32000}
            value={prompt}
            onChange={event => { setPrompt(event.target.value); setCaret(event.target.selectionStart); setSlashClosed(false); setSlashIndex(0) }}
            onSelect={event => setCaret(event.currentTarget.selectionStart)}
            onBlur={() => setSlashClosed(true)}
            onFocus={() => setSlashClosed(false)}
            aria-autocomplete="list"
            aria-expanded={Boolean(slashMatch)}
            onKeyDown={onKeyDown}
            placeholder={running ? 'Describe the next direction for this run…' : 'What should the swarm do? Type / for skills, @ to route to an agent.'}
          />
          {slashMatch && <SlashSkills skills={skills} query={slashQuery} active={slashIndex} onActive={setSlashIndex} onPick={pickSkill} />}
          <Text id="mission-instructions-hint" className="sr-only">{running ? '⌘ / Ctrl + Enter to steer' : '⌘ / Ctrl + Enter to launch'}</Text>
        </VStack>
      )}
      <HStack data-task-foot gap={2} vAlign="center">
        <IconButton data-task-mode label={mode === 'Task' ? 'Message agents directly' : 'Back to tasking'} tooltip={mode === 'Task' ? 'Message agents directly' : 'Back to tasking'} icon={mode === 'Task' ? <MessageSquare /> : <ArrowUpRight />} size="sm" variant="ghost" aria-pressed={mode === 'Broadcast'} onClick={() => setMode(mode === 'Task' ? 'Broadcast' : 'Task')} />
        {mode === 'Task' && chosenSkills.map(item => <button key={item.id} type="button" data-skill-chip aria-label={`Remove skill ${item.name}`} onClick={() => setAutomation({ skillIds: prefs.skillIds.filter(id => id !== item.id) })}>/{skillSlug(item.name)} <span aria-hidden="true">×</span></button>)}
        {(taskError || (mode === 'Task' && (!orchestrator.ready || !directory || !targets.length))) && <Text data-task-note type="supporting" color="secondary" role={taskError ? 'alert' : undefined} maxLines={1}>{taskError || emptyHint}</Text>}
        <StackItem size="fill" />
        <OrchestratorPicker catalog={orchestrator} onSetup={() => setSetupOrchestrator(true)} />
        {mode === 'Task' && <IconButton
          data-mission-submit
          label={running ? 'Queue update · ⌘↵' : 'Run task · ⌘↵'}
          tooltip={running ? 'Queue update · ⌘↵' : 'Run task · ⌘↵'}
          icon={running ? <Send /> : <ArrowUp />}
          variant="primary"
          size="sm"
          isDisabled={busy || (running ? !canSteer : !canRun)}
          onClick={submit}
        />}
      </HStack>
      </VStack>
      {setupOrchestrator&&<OrchestratorSetup catalog={orchestrator} onClose={()=>setSetupOrchestrator(false)} onOpenHarness={onOpenHarness}/>}
    </VStack>
  )
}
