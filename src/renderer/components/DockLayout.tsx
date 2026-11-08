import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react'
import { DockviewReact, themeDark, type DockviewApi, type IDockviewPanelProps, type DockviewReadyEvent, type SerializedDockview } from 'dockview-react'
import AgentTerminal, { type TerminalParams } from './AgentTerminal'
import ErrorBoundary from './ErrorBoundary'
import NativeAppPane from './NativeAppPane'
import WorkflowPane from './WorkflowPane'
import type { NativeWindow, SwarmRun } from '../../shared/bridge'
import PaneTab, { type PaneTabParams, type PanelKind } from './PaneTab'
import { VStack, HStack, Grid, Text } from '@astryxdesign/core'
import Button from './ui/code-button'
import { Icons } from '../lib/icons'
const { FolderOpen, Terminal } = Icons
import { validAgents, type AgentConfig, type Project } from '../lib/projects'
import { getPreferences } from '../lib/preferences'
import { normalizePane } from '../lib/pane-appearance'
import { readSetting, saveSetting } from '../lib/storage'
import { AGENT_LIMIT, planSwarm, validLayout } from '../lib/layout'
import { useWorkspace } from '../lib/workspace'
import { runtimeRotation, type AgentPreset } from '../lib/sessions'
import { clearRunSelection, getRun, selectRunTask } from '../lib/automation'

export type { PanelKind } from './PaneTab'
export type LayoutPreset = 'matrix' | 'focus' | 'dual' | 'solo' | 'wide'
export interface DockControls {
  addAgent(preset: AgentPreset, model?: string): void
  /** Opens a terminal pane that runs `command` straight away, e.g. a CLI's own sign-in. */
  addCommand(command: string, title: string): void
  addNative(window: NativeWindow): void
  replaceProgram(panelId: string, program: (AgentConfig & {model?: string}) | NativeWindow): void
  assignments(run: SwarmRun): void
  inspectTask(runId: string, taskId: string): boolean
  compose(agents: AgentConfig[]): void
  add(kind: PanelKind, direction?: 'right' | 'below' | 'within'): void
  preset(name: LayoutPreset): void
  grid(columns: number, rows: number, briefs?: string[]): void
  save(name: string): void
  load(name: string): void
  /** False when there was nothing stored under that name, so the name list can trust the result. */
  remove(name: string): boolean
  /** False when the source layout was missing or the name was unusable. */
  rename(from: string, to: string): boolean
  /** Builds the most square grid that fits `count`, then adds whatever is left over. */
  swarm(count: number, briefs?: string[]): void
  revealNative(windowId:number):void
  customize(): void
  focus(): void
  /** False when no such pane is open, so the rail can say so rather than doing nothing. */
  reveal(panelId: string): boolean
  /** Moves a pane to sit just before another; false when either is missing or they share a group. */
  moveBefore(panelId: string, targetId: string): boolean
  resume(): void
  /** Runtimes the machine actually has, applied to grids built from now on. */
  setRuntimes(runtimes: AgentPreset[]): void
  /** Remove one terminal agent, returning its previous 1-based number. */
  removeAgent(panelId: string): number | null
  /** Remove all workspace panes and forget the resumable layout for this project. */
  clearSwarm(): void
}

/**
 * A layout saved before the broadcast deck was pinned to the bottom of the shell
 * still names a `broadcast` panel, and dockview would happily rebuild it — which
 * put a second prompt box inside the dock, competing with the real one for the
 * same running agents. The panel still loads, so an old layout is not corrupted
 * and has to be edited by hand; it just points at the deck that is actually there.
 */
function BroadcastNotice({ api }: IDockviewPanelProps) {
  return <VStack as="section" aria-label="Broadcast deck" height="100%" minHeight="calc(var(--spacing-10) * 3)" padding={4} gap={3} hAlign="center" vAlign="center">
    <Text weight="medium">Broadcast is in the command bar</Text>
    <Text type="supporting" color="secondary" style={{ textAlign: 'center' }}>
      Close this older panel and choose Broadcast in the command bar.
    </Text>
    <Button label="Close this panel" size="sm" variant="ghost" onClick={() => void api.close()} />
  </VStack>
}

/** Stable identity: dockview rebuilds its whole API when this object changes. */
const tabComponents = { pane: PaneTab }
const widgetTitles: Record<Exclude<PanelKind, 'terminal'>, string> = { visualizer: 'Spectrum', gif: 'Media deck', broadcast: 'Broadcast', native:'App window', workflow:'Assignment' }

/** Wraps a pane so a failure costs one agent rather than the whole swarm. */
function PaneBoundary({ kind, children }: { kind: PanelKind; children: ReactNode }) {
  return <ErrorBoundary label={kind === 'terminal' ? 'This agent' : widgetTitles[kind]}>{children}</ErrorBoundary>
}

const components = {
  terminal: (props: IDockviewPanelProps<TerminalParams>) => <PaneBoundary kind="terminal"><AgentTerminal {...props} /></PaneBoundary>,
  // Restore recognizes legacy widgets, then removes them before mounting a second audio graph.
  visualizer: () => null,
  gif: () => null,
  native: NativeAppPane,
  workflow: WorkflowPane,
  broadcast: (props: IDockviewPanelProps) => <PaneBoundary kind="broadcast"><BroadcastNotice {...props} /></PaneBoundary>
}
const widgets: { kind: PanelKind; label: string }[] = [
  { kind: 'visualizer', label: 'Spectrum' },
  { kind: 'broadcast', label: 'Broadcast' }
]

export function panelName(kind: PanelKind, number?: number): string {
  return kind === 'terminal' ? `Agent ${number ?? 1}` : widgetTitles[kind]
}

type DockParams = TerminalParams & PaneTabParams

function tabParams(kind: PanelKind, number?: number): PaneTabParams {
  return { kind, number }
}

/**
 * Layouts saved before the title-free tabs existed have no `tabComponent`, so
 * dockview would fall back to its default tab and print the title again. This
 * re-points every panel at the compact tab and fills in the name its close
 * button needs, so older saved layouts keep working instead of silently
 * regressing to titled tabs.
 */
function normalizeLayout(layout: SerializedDockview): SerializedDockview {
  const widgets = new Set<PanelKind>(['visualizer', 'gif', 'broadcast', 'native', 'workflow'])
  return {
    ...layout,
    panels: Object.fromEntries(Object.entries(layout.panels).map(([id, panel]) => {
      const kind = panel.contentComponent as PanelKind
      const number = typeof panel.params?.number === 'number' ? panel.params.number : undefined
      const params = { ...panel.params, ...tabParams(widgets.has(kind) ? kind : 'terminal', number) }
      return [id, { ...panel, tabComponent: 'pane', params }]
    }))
  }
}

function restoreLayout(api: DockviewApi, layout: SerializedDockview): void {
  api.fromJSON(normalizeLayout(layout))
  // Old layouts can still name these panels; the sidebar now owns their one live instance.
  for (const panel of [...api.panels]) if (panel.view.contentComponent === 'visualizer' || panel.view.contentComponent === 'gif') api.removePanel(panel)
}

function buildPreset(api: DockviewApi, preset: LayoutPreset): void {
  api.clear()
  const terminal = (id: string, number: number, runtime: AgentPreset, position?: { referencePanel: string; direction: 'right' | 'below' }) =>
    api.addPanel<DockParams>({ id, component: 'terminal', tabComponent: 'pane', title: `Agent ${number}`, params: { preset: runtime, number, ...tabParams('terminal', number) }, renderer: 'always', position })

  terminal('agent-1', 1, 'claude')
  if (preset === 'wide' || preset === 'matrix' || preset === 'dual') terminal('agent-2', 2, 'codex', { referencePanel: 'agent-1', direction: 'right' })
  if (preset === 'matrix') {
    terminal('agent-3', 3, 'aider', { referencePanel: 'agent-1', direction: 'below' })
    terminal('agent-4', 4, 'zsh', { referencePanel: 'agent-2', direction: 'below' })
  }
  api.getPanel('agent-1')?.api.setActive()
}

/** Preserve every selected harness, command and brief, including partial final rows. */
function buildAgents(api: DockviewApi, agents: AgentConfig[], columns = Math.min(4, Math.ceil(Math.sqrt(agents.length)))): void {
  if (!validAgents(agents)) throw new Error('Invalid agent configuration.')
  api.clear()
  agents.forEach((agent, index) => {
    const number = index + 1
    const firstRow = index < columns
    api.addPanel<DockParams>({
      id: `agent-${number}`, component: agent.app ? 'native':'terminal', tabComponent: 'pane', title: agent.app?.name ?? `Agent ${number}`,
      params: { ...agent, number, ...tabParams(agent.app ? 'native':'terminal', number) }, renderer: 'always',
      position: index === 0 ? undefined : { referencePanel: `agent-${firstRow ? number - 1 : number - columns}`, direction: firstRow ? 'right' : 'below' }
    })
  })
  for (const group of api.groups) group.api.setSize({width:api.width / columns,height:api.height / Math.ceil(agents.length / columns)})
  api.getPanel('agent-1')?.api.setActive()
}

export default forwardRef<DockControls, { project: Project | null; onInitialized: (error?: Error) => void; onPanelCount?: (count: number) => void; onOpenProject?: () => void; onAddAgent?: () => void }>(function DockLayout({ project, onInitialized,onPanelCount,onOpenProject,onAddAgent }, ref) {
  const dock = useRef<DockviewApi | null>(null)
  const subscription = useRef<{ dispose(): void } | undefined>(undefined)
  const focusSubscription = useRef<{ dispose(): void } | undefined>(undefined)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const sequence = useRef(1)
  const [dragging,setDragging] = useState(false)
  const [hover,setHover] = useState('')
  const host = useRef<HTMLDivElement>(null)
  const drag = useRef<{id:string;x:number;y:number;active:boolean}|null>(null)
  function syncHeaders(): void { for (const group of dock.current?.groups ?? []) { const hidden = group.panels.length < 2; if (group.header.hidden !== hidden) group.header.hidden = hidden } }
  function rework(id: string,layout: string): void {
    const api = dock.current,panel = api?.getPanel(id)
    if (!api || !panel) return
    if (layout === 'focus') { panel.api.maximize(); return }
    if (api.activePanel?.api.isMaximized()) api.activePanel.api.exitMaximized()
    const panels = [panel,...api.panels.filter(item => item.id !== id)]
    // Move live panel objects, preserving mounted terminals and capture streams.
    for (const other of panels.slice(1)) other.api.moveTo({group:panel.group,position:'center'})
    const columns = layout === 'grid' ? Math.ceil(Math.sqrt(panels.length)) : layout === 'columns' ? panels.length : 1
    if (layout !== 'tabs') panels.slice(1).forEach((other,index) => {
      const i = index+1
      other.api.moveTo({group:panels[i < columns ? i-1:i-columns].group,position:i < columns ? 'right':'bottom'})
    })
    if (layout !== 'tabs') for (const group of api.groups) group.api.setSize({width:api.width/columns,height:api.height/Math.ceil(panels.length/columns)})
    panel.api.setActive(); syncHeaders(); persist()
  }
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const current = drag.current
      if (!current) return
      if (!current.active && Math.hypot(event.clientX-current.x,event.clientY-current.y) > 8) { current.active = true; setDragging(true) }
      if (!current.active) return
      event.preventDefault()
      const choice = document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-snap]') as HTMLElement | null
      setHover(choice?.dataset.snap ?? '')
    }
    const end = (event: PointerEvent) => {
      const current = drag.current
      const choice = document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-snap]') as HTMLElement | null
      if (current?.active && choice?.dataset.snap) rework(current.id,choice.dataset.snap)
      drag.current = null; setDragging(false); setHover('')
    }
    const cancel = (event: KeyboardEvent) => { if(event.key === 'Escape') {drag.current = null;setDragging(false);setHover('')} }
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',end);window.addEventListener('keydown',cancel)
    return () => {window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',end);window.removeEventListener('keydown',cancel)}
  },[])
  /** Runtimes discovered on this machine, so a new swarm starts with real CLIs. */
  const activeRuntimes = useRef<AgentPreset[]>(runtimeRotation)
  const { notify } = useWorkspace()
  function persist(): void {
    if (!dock.current) return
    try { saveSetting(`lastLayout.${project?.path ?? 'scratch'}`,  dock.current.toJSON()) }
    catch (error) { notify(`Layout save failed: ${String(error)}`) }
  }
  function replaceSequence(next: number): void { sequence.current = next }
  /** Where a new pane goes: split the roomiest group along its long side, or tab into it once a split would be too cramped. */
  function roomyPosition(api: DockviewApi): {referenceGroup: string, direction: 'right' | 'below' | 'within'} | undefined {
    const groups = api.groups
    if (!groups.length) return undefined
    const group = groups.reduce((best, item) => item.width * item.height > best.width * best.height ? item : best)
    const wide = group.width >= group.height * 1.2
    const room = wide ? group.width / 2 : group.height / 2
    return {referenceGroup: group.id, direction: room < (wide ? 300 : 200) ? 'within' : wide ? 'right' : 'below'}
  }
  /** Opens one panel, respecting the same ceilings `validLayout` enforces on load. */
  function addOne(kind: PanelKind, direction: 'right' | 'below' | 'within' = 'right'): boolean {
    if(kind === 'gif') return false
    if (kind === 'visualizer') { window.dispatchEvent(new CustomEvent('swarm:widget',{detail:kind})); return true }
    const api = dock.current
    if (!api || kind === 'native' || kind === 'workflow') return false
    if (api.panels.length >= 40 || (kind === 'terminal' && api.panels.filter(panel => panel.view.contentComponent === 'terminal').length >= AGENT_LIMIT)) { notify('Workspace panel limit reached.'); return false }
    const number = sequence.current++
    api.addPanel<DockParams>({ id: `${kind}-${crypto.randomUUID()}`, component: kind, tabComponent: 'pane', title: panelName(kind, kind === 'terminal' ? number : undefined), params: { preset: getPreferences().defaultHarness, custom: getPreferences().defaultCommand, number, ...tabParams(kind, kind === 'terminal' ? number : undefined) }, renderer: 'always', position: direction === 'right' ? roomyPosition(api) : api.activePanel ? { referencePanel: api.activePanel.id, direction } : undefined })
    return true
  }
  function inspectTask(runId: string,taskId: string): boolean {
      const api = dock.current,run = getRun(runId),task = run?.tasks.find(item => item.id === taskId)
      if (!api || !run || !task) {notify('This task is no longer in the retained run history.','error');return false}
      const id = `inspection-${runId}-${taskId}`
      const existing = api.getPanel(id)
      if (existing) {existing.api.setActive();selectRunTask(runId,taskId);return true}
      if (api.panels.length >= 40) {notify('Workspace panel limit reached. Close a pane before inspecting another task.');return false}
      const target = run.targets.find(item => item.id === task.targetId)
      const reference = target?.panelId && api.getPanel(target.panelId) ? target.panelId:api.activePanel?.id
      const panel = api.addPanel({id,component:'workflow',tabComponent:'pane',title:task.title,params:{runId,taskId,title:task.title,kind:'workflow'},renderer:'always',position:reference ? {referencePanel:reference,direction:'within'}:undefined})
      panel.api.setActive();selectRunTask(runId,taskId);syncHeaders();persist();return true
  }
  useEffect(() => {
    const inspect = (event: Event) => {
      const detail = (event as CustomEvent<{runId: string;taskId: string}>).detail
      if (typeof detail?.runId === 'string' && typeof detail?.taskId === 'string') inspectTask(detail.runId,detail.taskId)
    }
    window.addEventListener('swarm:inspect-task',inspect)
    return () => window.removeEventListener('swarm:inspect-task',inspect)
  },[])
  useEffect(() => {
    window.addEventListener('beforeunload', persist)
    return () => { window.removeEventListener('beforeunload', persist); if (saveTimer.current) clearTimeout(saveTimer.current); subscription.current?.dispose();focusSubscription.current?.dispose() }
  }, [notify, project?.path])
  useImperativeHandle(ref, () => ({
    addAgent(preset,model) {
      const api = dock.current
      if (!api) return
      if (api.panels.length >= 40 || api.panels.filter(p => p.view.contentComponent === 'terminal').length >= AGENT_LIMIT) {notify('Workspace panel limit reached.');return}
      const number = sequence.current++
      api.addPanel({id:`agent-${crypto.randomUUID()}`,component:'terminal',tabComponent:'pane',title:`Agent ${number}`,params:{preset,model,number,kind:'terminal'},renderer:'always',position:roomyPosition(api)})
      syncHeaders()
    },
    addCommand(command,title) {
      const api = dock.current
      if (!api) return
      if (api.panels.length >= 40 || api.panels.filter(p => p.view.contentComponent === 'terminal').length >= AGENT_LIMIT) {notify('Workspace panel limit reached.');return}
      const number = sequence.current++
      api.addPanel({id:`agent-${crypto.randomUUID()}`,component:'terminal',tabComponent:'pane',title,params:{preset:'custom',custom:command,autostart:true,number,kind:'terminal',appearance:normalizePane({title})},renderer:'always',position:roomyPosition(api)})
      syncHeaders()
    },
    addNative(window) {
      const api = dock.current
      if (!api || api.panels.length >= 40) return
      const id = `native-${window.windowId}`
      const existing = api.panels.find(panel => panel.view.contentComponent === 'native' && panel.params?.window?.windowId === window.windowId)
      if (existing) {existing.api.setActive();return}
      api.addPanel({id,component:'native',tabComponent:'pane',title:window.appName,params:{window,kind:'native'},renderer:'always',position:roomyPosition(api)});syncHeaders()
    },
    replaceProgram(panelId,program) {
      const api = dock.current,panel = api?.getPanel(panelId)
      if (!api || !panel) return
      const native = 'windowId' in program
      if (!native && !validAgents([program])) throw new Error('Invalid program.')
      const number = panel.params?.number ?? sequence.current++
      const group = panel.group, index = group.panels.indexOf(panel)
      // Mount the replacement in the same group before removing its predecessor.
      const next = api.addPanel({id:`program-${crypto.randomUUID()}`,component:native ? 'native':'terminal',tabComponent:'pane',title:native ? program.appName:`Agent ${number}`,params:native ? {appearance:panel.params?.appearance,window:program,kind:'native',number}:{...program,appearance:panel.params?.appearance,kind:'terminal',number},renderer:'always',position:{referencePanel:panel.id,direction:'within',index}})
      api.removePanel(panel);next.api.setActive();syncHeaders();persist()
    },
    assignments(run) {
      const api = dock.current
      if (!api) return
      for (const target of run.targets) {
        if (target.windowId !== undefined) continue
        const assigned = run.tasks.filter(task => task.targetId === target.id)
        const task = assigned.find(task => task.status === 'running') ?? assigned.find(task => task.status === 'queued') ?? assigned.at(-1)
        if (!task) continue
        const id = `task-${run.id}-${target.id}`
        const existing = api.getPanel(id)
        const params = {runId:run.id,taskId:task.id,title:task.title,kind:'workflow'}
        if (existing) {existing.api.updateParameters(params);existing.api.setTitle(task.title);continue}
        if (api.panels.length >= 40) continue
        const reference = target.panelId && api.getPanel(target.panelId) ? target.panelId:api.activePanel?.id
        api.addPanel({id,component:'workflow',tabComponent:'pane',title:task.title,params,renderer:'always',position:reference ? {referencePanel:reference,direction:'within'}:undefined})
      }
      syncHeaders()
    },
    inspectTask,
    compose(agents) { if (!dock.current) throw new Error('Workspace is still loading. Please try again.'); buildAgents(dock.current, agents); replaceSequence(agents.length+1) },
    setRuntimes(next) { activeRuntimes.current = next.length ? next : runtimeRotation },
    add(kind, direction = 'right') { addOne(kind, direction) },
    preset(name) { if (dock.current) { buildPreset(dock.current, name); updateSequence() } },
    grid(columns, rows, briefs = []) {
      if (!dock.current) return
      const safeColumns = Math.min(4, Math.max(1, Math.round(columns)))
      const safeRows = Math.min(4, Math.max(1, Math.round(rows)))
      if (safeColumns * safeRows > 16) { notify('Grids are limited to 16 agents.'); return }
      buildAgents(dock.current, Array.from({ length: safeColumns * safeRows }, (_, i) => ({ preset: activeRuntimes.current[i % activeRuntimes.current.length], task: briefs[i] ?? '', custom: '' })), safeColumns)
      replaceSequence(safeColumns * safeRows + 1)
      notify(`Grid set to ${safeColumns} × ${safeRows}.`)
    },
    resume() {
      const stored = readSetting<unknown>(`lastLayout.${project?.path ?? 'scratch'}`, null)
      if (!validLayout(stored)) { notify('There is no earlier session to resume.'); return }
      try { if (dock.current) restoreLayout(dock.current,stored); updateSequence(); notify('Resumed the previous session.') }
      catch (error) { notify(`Could not resume: ${String(error)}`) }
    },
    save(name) {
      if (!dock.current) return
      try { saveSetting(`preset.${name}`, dock.current.toJSON()); notify(`Saved layout: ${name}`) } catch (error) { notify(`Layout save failed: ${String(error)}`) }
    },
    load(name) {
      const layout = readSetting<unknown>(`preset.${name}`, null)
      if (!validLayout(layout)) { notify('This saved layout is missing or invalid.'); return }
      try { if (dock.current) restoreLayout(dock.current,layout); updateSequence(); notify(`Loaded layout: ${name}`) }
      catch (error) { notify(`Could not restore layout: ${String(error)}`); if (dock.current && !dock.current.panels.length) buildPreset(dock.current, 'matrix') }
    },
    remove(name) {
      if (!validLayout(readSetting<unknown>(`preset.${name}`, null))) { notify(`There is no saved layout called ${name}.`); return false }
      try {
        localStorage.removeItem(`swarm.v1.preset.${name}`)
        notify(`Deleted layout: ${name}`)
        return true
      } catch (error) { notify(String(error)); return false }
    },
    rename(from, to) {
      const target = to.trim()
      if (!target || target.length > 60) { notify('Enter a layout name between 1 and 60 characters.'); return false }
      if (from === target) return false
      const layout = readSetting<unknown>(`preset.${from}`, null)
      if (!validLayout(layout)) { notify('That saved layout is missing or invalid.'); return false }
      try {
        saveSetting(`preset.${target}`, layout)
        localStorage.removeItem(`swarm.v1.preset.${from}`)
        notify(`Renamed layout to ${target}.`)
        return true
      } catch (error) { notify(String(error)); return false }
    },
    swarm(count, briefs = []) {
      const plan = planSwarm(count)
      if (plan.clamped) notify(`A swarm is ${AGENT_LIMIT} agents at most, so this is ${plan.count}.`)
      const api = dock.current
      if (!api) return
      const runtimes = activeRuntimes.current
      const brief = (index: number) => briefs[index] ?? ''
      const gridAgents = Array.from({ length: plan.columns * plan.rows }, (_, i) => ({ preset: runtimes[i % runtimes.length], task: brief(i), custom: '' }))
      buildAgents(api, gridAgents, plan.columns)
      // Whatever did not fit the square grid is added beside it, so the swarm
      // lands on exactly the number asked for instead of quietly rounding down.
      for (let i = plan.columns * plan.rows; i < plan.count; i++) addOne('terminal', 'right')
      replaceSequence(plan.count + 1)
      if (!plan.overflow) notify(`Swarm set to ${plan.columns} × ${plan.rows}.`)
    },
    revealNative(windowId) {dock.current?.panels.find(panel=>panel.params?.window?.windowId===windowId)?.api.setActive()},
    customize() {const panel=dock.current?.activePanel;if(panel) window.dispatchEvent(new CustomEvent('swarm:customize',{detail:panel.id}));else notify('Select an agent pane to customize.')},
    focus() {
      const api = dock.current?.activePanel?.api
      if (!api) return
      api.isMaximized() ? api.exitMaximized() : api.maximize()
    },
    moveBefore(panelId, targetId) {
      const api = dock.current, panel = api?.getPanel(panelId), target = api?.getPanel(targetId)
      if (!api || !panel || !target || panel.group === target.group) return false
      panel.group.api.moveTo({ group: target.group, position: 'left' })
      panel.api.setActive()
      return true
    },
    reveal(panelId) {
      const panel = dock.current?.getPanel(panelId)
      if (!panel) return false
      panel.api.setActive()
      return true
    },
    removeAgent(panelId) {
      const api=dock.current,panel=api?.getPanel(panelId)
      if (!api || !panel || panel.view.contentComponent !== 'terminal') return null
      const removedNumber=Number(panel.params?.number)
      api.removePanel(panel)
      const remaining=api.panels.filter(item=>item.view.contentComponent==='terminal').sort((a,b)=>Number(a.params?.number)-Number(b.params?.number))
      remaining.forEach((item,index)=>{
        const number=index+1
        item.api.updateParameters({...item.params,number})
        const appearance=item.params?.appearance as {title?:string}|undefined
        item.api.setTitle(appearance?.title || `Agent ${number}`)
      })
      replaceSequence(remaining.length+1);syncHeaders();persist()
      return Number.isFinite(removedNumber) ? removedNumber : null
    },
    clearSwarm() {
      const api=dock.current
      if (!api) return
      if (saveTimer.current) {clearTimeout(saveTimer.current);saveTimer.current=undefined}
      api.clear()
      if (saveTimer.current) {clearTimeout(saveTimer.current);saveTimer.current=undefined}
      try { localStorage.removeItem(`swarm.v1.lastLayout.${project?.path ?? 'scratch'}`) } catch { /* best effort; the project config is cleared by App */ }
      replaceSequence(1)
    }
  }))
  function updateSequence(): void {
    sequence.current = Math.max(1, ...(dock.current?.panels.map(panel => Number(panel.params?.number || 0) + 1) || []))
  }
  function ready(event: DockviewReadyEvent): void {
    dock.current = event.api
    /* A launch builds the swarm the project was composed with — every agent
       present, every one stopped — and nothing else.

       It deliberately does NOT restore the previous panel arrangement. That
       arrangement is a session, and a session is the user's own work: rebuilding
       it silently on every launch means an app that decides what you were doing
       before you said anything, and there is no way back to a clean cockpit once
       it has rearranged itself. `resume()` is one deliberate click away instead,
       and it is offered in Settings -> Layouts. */
    try {
      if (project?.agents.length) { buildAgents(event.api, project.agents, project.arrangement === 'columns' ? project.agents.length : project.arrangement === 'rows' ? 1 : undefined); replaceSequence(project.agents.length + 1) }
      queueMicrotask(() => onInitialized())
    } catch (error) { queueMicrotask(() => onInitialized(error instanceof Error ? error : new Error(String(error)))) }
    syncHeaders();onPanelCount?.(event.api.panels.length)
    focusSubscription.current = event.api.onDidActivePanelChange(() => {
      const panel = event.api.activePanel
      const params = panel?.params
      if (panel?.view.contentComponent === 'workflow' && typeof params?.runId === 'string' && typeof params?.taskId === 'string') selectRunTask(params.runId,params.taskId)
      else if (panel) clearRunSelection()
    })
    subscription.current = event.api.onDidLayoutChange(() => {
      syncHeaders();onPanelCount?.(event.api.panels.length)
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(persist, 400)
    })
  }
  return <VStack ref={host} height="100%" style={{position:'relative'}} onPointerDownCapture={event => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button,input,textarea,select,[role="combobox"]')) return
    const header = (event.target as HTMLElement).closest('[data-pane-drag]') as HTMLElement | null
    const widgetHeader = (event.target as HTMLElement).closest('.widget-head')
    const widget = widgetHeader?.closest('[data-widget-pane]') as HTMLElement | null
    const panelId = header?.dataset.paneDrag ?? widget?.dataset.widgetPane
    if (panelId) drag.current = {id:panelId,x:event.clientX,y:event.clientY,active:false}
  }}><DockviewReact className="swarm-dock" theme={themeDark} components={components} tabComponents={tabComponents} onReady={ready} disableFloatingGroups={false} watermarkComponent={() => (
    <VStack data-spring-photo="empty" height="100%" hAlign="center" vAlign="center" gap={4}><Text data-empty-invite>Set up a project, or add an agent to begin.</Text><HStack data-empty-actions gap={2}>{onOpenProject && <Button label="Open project" icon={<FolderOpen />} variant="secondary" onClick={onOpenProject} />}{onAddAgent && <Button label="Add an agent" icon={<Terminal />} variant="ghost" onClick={onAddAgent} />}</HStack></VStack>
  )} />
  {dragging && <VStack role="dialog" aria-label="Rework layout" padding={3} gap={2} style={{position:'absolute',top:'var(--spacing-4)',left:'50%',transform:'translateX(-50%)',zIndex:50,background:'color-mix(in srgb, var(--color-background-popover) 84%, transparent)',backdropFilter:'blur(var(--spacing-4))',border:'var(--border-width) solid var(--color-border)',borderRadius:'var(--radius-container)',boxShadow:'var(--elevation-3)',width:'min(90%, calc(var(--spacing-10) * 16))'}}><Text type="supporting" color="secondary">Drop onto an arrangement · Esc to cancel</Text><HStack gap={2}>{[{id:'grid',label:'Grid',cells:4,columns:2},{id:'columns',label:'Columns',cells:3,columns:3},{id:'rows',label:'Rows',cells:3,columns:1},{id:'tabs',label:'Stack',cells:1,columns:1},{id:'focus',label:'Focus',cells:1,columns:1}].map(choice => <Button key={choice.id} data-snap={choice.id} label={choice.label} variant={hover === choice.id ? 'primary':'secondary'} onClick={() => {if(drag.current) rework(drag.current.id,choice.id);drag.current=null;setDragging(false)}} style={{flex:1,height:'auto',padding:'var(--spacing-3)'}}><VStack gap={2} width="100%"><Grid columns={choice.columns} gap={1} height="calc(var(--spacing-3) * 4)">{Array.from({length:choice.cells},(_,i) => <VStack key={i} style={{background:'var(--color-border)',borderRadius:'var(--radius-1)',minHeight:'var(--spacing-2)'}} />)}</Grid><Text type="supporting">{choice.label}</Text></VStack></Button>)}</HStack></VStack>}
  </VStack>
})

export { widgets }
