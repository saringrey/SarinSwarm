import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppShell, Theme, HStack, VStack, StackItem, Text } from '@astryxdesign/core'
import { Icons } from './lib/icons'
const { Minus, Expand, X, FolderOpen, PanelLeft, PanelRight } = Icons
import Button from './components/ui/code-button'
import IconButton from './components/ui/animated-icon-button'
import AsciiFlower from './components/ui/ascii-flower'
import SplashShader from './components/SplashShader'
import SplashLandscape from './components/SplashLandscape'
import { isReactiveShader } from './lib/live-shaders'

import DockLayout, { type DockControls } from './components/DockLayout'
import { CommandPalette } from '@astryxdesign/core/CommandPalette'
import { createStaticSource } from '@astryxdesign/core/Typeahead'
import type { WorkspaceToolsSection } from './components/WorkspaceTools'
import RightSidebar, { type QuickAction, type RightPanel } from './components/RightSidebar'
import {connectRuns, useRun} from './lib/automation'
import { useStatusReport } from './lib/status-report'
import { useSoundCues } from './lib/sound-cues'
import CommandDeck from './components/CommandDeck'
import LaunchIntro from './components/LaunchIntro'
import Sidebar from './components/Sidebar'
import SwarmActionDialog from './components/SwarmActionDialog'
import { useSessions, isRunning, runtimeRotation, presets, agentStatus, type AgentPreset } from './lib/sessions'
import Screensaver from './components/Screensaver'
import { ATTENTION, WORKING } from '../shared/status'
import { runtimesFor, scan } from './lib/providers'
import { readBody, readSetting, saveSetting } from './lib/storage'
import { WorkspaceContext, type Tone } from './lib/workspace'
import { readProjects, saveProject, type Project } from './lib/projects'
import { usePreferences, useSystemReducedMotion } from './lib/preferences'
import { swarmTheme } from './swarm-theme'
import { applyBody, emitThemeChange } from './lib/theme'
import { isWindows } from './lib/platform'
// Dialogs that only open on demand load on demand, keeping them out of the startup bundle.
// The launcher carries its own WebGL scenes; load it only when it is shown.
const SplashScreen = lazy(() => import('./components/SplashScreen'))
const Settings = lazy(() => import('./components/Settings'))
const AppLauncher = lazy(() => import('./components/AppLauncher'))
const ShortcutSheet = lazy(() => import('./components/ShortcutSheet'))

/** Long enough to read a sentence; the toast also pauses while it is hovered. */
const TOAST_MS = 6000

export default function App() {
  const dock = useRef<DockControls>(null)
  useEffect(connectRuns,[])
  const prefs = usePreferences()
  const theme = useMemo(() => swarmTheme(prefs), [prefs])
  // One motion flag on the root, so any CSS effect can stop for either the app or the system setting.
  const systemReduced = useSystemReducedMotion()
  const still = prefs.reducedMotion || systemReduced || prefs.animationSpeed === 0
  useEffect(() => { document.documentElement.dataset.motion = still ? 'still' : 'full' }, [still])
  const [projects, setProjects] = useState(readProjects)
  const [staged, setStaged] = useState<Project | null>(null)
  const [startPending,setStartPending] = useState(false)
  const transaction = useRef<{ resolve(): void; reject(error: Error): void } | null>(null)
  const [splash, setSplash] = useState(() => !readProjects().completed || prefs.startup === 'setup')
  const [settings, setSettings] = useState(false)
  const [settingsSection,setSettingsSection]=useState('Interface')
  const [launcherTab,setLauncherTab]=useState('Apps')
  const [appLauncher, setAppLauncher] = useState(false)
  const [programTarget,setProgramTarget] = useState<string | null>(null)
  function launchpad(panelId: string | null = null): void { setProgramTarget(panelId);setLauncherTab('Apps'); setAppLauncher(true) }
  useEffect(() => {
    const reveal=(event:Event)=>dock.current?.revealNative((event as CustomEvent).detail)
    window.addEventListener('swarm:reveal-native',reveal)
    const change = (event: Event) => launchpad((event as CustomEvent<string>).detail)
    window.addEventListener('swarm:program',change)
    return () => {window.removeEventListener('swarm:program',change);window.removeEventListener('swarm:reveal-native',reveal)}
  },[])
  const [rail, setRail] = useState(true)
  const [openingProject, setOpeningProject] = useState(false)
  const [toast, setToast] = useState<{ message: string; tone: Tone } | null>(null)
  const [deleteRequest, setDeleteRequest] = useState<{ kind: 'swarm' } | { kind: 'agent'; panelId: string; number: number } | { kind: 'selected-agents'; panelIds: string[] } | null>(null)
  const [closeRequest, setCloseRequest] = useState<{ quit: boolean } | null>(null)
  const [savedNames, setSavedNames] = useState<string[]>(() => readSetting('presetNames', []))
  const [draftName, setDraftName] = useState('')
  const [nameProblem, setNameProblem] = useState('')
  const [grid, setGrid] = useState({ columns: 2, rows: 2 })
  const [swarmSize, setSwarmSize] = useState(4)
  const [focusMode, setFocusMode] = useState(false)
  const [shortcuts, setShortcuts] = useState(false)
  const [palette, setPalette] = useState(false)
  const [tools, setTools] = useState<WorkspaceToolsSection | null>(null)
  const [rightOpen, setRightOpenState] = useState(() => readSetting<boolean>('rightSidebarOpen', false) === true)
  const [rightPanel, setRightPanel] = useState<RightPanel>('Usage')
  const setRightOpen = (open: boolean) => { setRightOpenState(open); try { saveSetting('rightSidebarOpen', open) } catch { /* a missed preference is not worth a toast */ } }
  const openTool = (section: WorkspaceToolsSection) => { setTools(section); setRightPanel('Tools'); setRightOpen(true) }
  const [recoveryCount, setRecoveryCount] = useState(0)
  const [panelCount, setPanelCount] = useState(0)
  const [screensaver, setScreensaver] = useState(false)
  useEffect(() => {
    if (splash) return
    let active = true
    void window.swarm?.runs.recovery().then(entries => { if (active) setRecoveryCount(entries.length) }).catch(error => notify(String(error),'error'))
    return () => { active = false }
  },[splash,tools])
  /** Read inside the keydown handler without re-binding it on every toggle. */
  const shortcutsOpen = useRef(false)
  useEffect(() => { shortcutsOpen.current = shortcuts }, [shortcuts])
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const agents = useSessions()
  const live = agents.filter(isRunning)
  const run = useRun()
  useStatusReport(agents, run, prefs.notifications, prefs.menuBar)
  useSoundCues(agents, run, prefs.soundCues)
  // Screensaver after the chosen idle time; any input resets the clock.
  const lastInput = useRef(Date.now())
  useEffect(() => {
    const touch = () => { lastInput.current = Date.now() }
    for (const type of ['keydown', 'pointerdown', 'pointermove', 'wheel']) window.addEventListener(type, touch, true)
    return () => { for (const type of ['keydown', 'pointerdown', 'pointermove', 'wheel']) window.removeEventListener(type, touch, true) }
  }, [])
  useEffect(() => {
    if (!prefs.screensaverMinutes) return
    const timer = setInterval(() => { if (Date.now() - lastInput.current >= prefs.screensaverMinutes * 60_000) setScreensaver(true) }, 15_000)
    return () => clearInterval(timer)
  }, [prefs.screensaverMinutes])
  const statuses = agents.map(agent => agentStatus(agent, run).label)
  const working = statuses.filter(label => (WORKING as readonly string[]).includes(label)).length
  const waiting = statuses.filter(label => (ATTENTION as readonly string[]).includes(label)).length
  const wake = useCallback(() => { lastInput.current = Date.now(); setScreensaver(false) }, [])
  // The menu bar and notifications act on the workspace through these commands.
  useEffect(() => window.swarm?.app.onTrayCommand(command => {
    if (command.kind === 'reveal') { dismissSplash(); dock.current?.reveal(command.panel) }
    else void window.swarm?.runs[command.action](command.id).catch(error => notify(String(error), 'error'))
  }), [])
  const project = staged ?? projects.current
  // A CLI's own sign-in runs in a visible pane, so close whatever covers the workspace.
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ command?: unknown; title?: unknown }>).detail
      if (typeof detail?.command !== 'string' || typeof detail.title !== 'string') return
      setSettings(false)
      dismissSplash()
      dock.current?.addCommand(detail.command, detail.title)
    }
    window.addEventListener('swarm:sign-in', open)
    return () => window.removeEventListener('swarm:sign-in', open)
  }, [])
  const liveCount = useRef(0)
  liveCount.current = live.length
  // With nothing running there is nothing to keep or remove, so close without asking.
  useEffect(() => window.swarm?.window.onCloseRequest(request => {
    if (liveCount.current === 0) void window.swarm?.window.completeClose(true)
    else setCloseRequest(request)
  }), [])
  useEffect(() => {
    const request = (event: Event) => {
      const detail=(event as CustomEvent<{panelId?:unknown;number?:unknown}>).detail
      if (typeof detail?.panelId === 'string' && typeof detail.number === 'number' && Number.isInteger(detail.number)) setDeleteRequest({kind:'agent',panelId:detail.panelId,number:detail.number})
    }
    window.addEventListener('swarm:delete-agent',request)
    return () => window.removeEventListener('swarm:delete-agent',request)
  }, [])
  useEffect(() => {
    if (!startPending || splash || staged || !project || agents.length !== project.agents.filter(agent => !agent.app).length) return
    // Wait until the composed terminals mount their launch listeners and become visible.
    const frame = requestAnimationFrame(() => {
      setStartPending(false)
      window.dispatchEvent(new CustomEvent('swarm:start'))
    })
    return () => cancelAnimationFrame(frame)
  },[startPending,splash,staged,project,agents])
  const notify = useCallback((message: string, tone: Tone = 'info') => {
    setToast({ message, tone })
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS)
  }, [])
  useEffect(() => { void window.swarm?.window.present(splash ? 'launch':'workspace', !prefs.reducedMotion && prefs.animationSpeed > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches).catch(error => notify(String(error),'error')) },[splash,notify,prefs.reducedMotion,prefs.animationSpeed])
  /** WCAG 2.2.1: a message you are reading must not be taken away on a timer. */
  function holdToast(hold: boolean): void {
    clearTimeout(toastTimer.current)
    if (hold && toast) toastTimer.current = setTimeout(() => setToast(null), TOAST_MS)
  }
  useEffect(() => () => clearTimeout(toastTimer.current), [])
  useEffect(() => {
    const showTools = () => { setRail(true); setFocusMode(false) }
    window.addEventListener('swarm:widget',showTools)
    return () => window.removeEventListener('swarm:widget',showTools)
  },[])
  /* Nothing in this app was reachable from the keyboard before this: every
     action lived behind a click. A cockpit is run with both hands on the
     keyboard, and a shortcut nobody can discover is not a feature, so the sheet
     in Settings documents the same table this binds. */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        // Topmost first, so the dialog you can see is the one that closes.
        if (palette) { setPalette(false); return }
        if (deleteRequest) { setDeleteRequest(null); return }
        if (closeRequest) { setCloseRequest(null); void window.swarm?.window.completeClose(false); return }
        if (shortcutsOpen.current) { shortcutsOpen.current = false; setShortcuts(false); return }
        if (settings) { setSettings(false); return }
        if (appLauncher) { setAppLauncher(false); return }
        if (splash) dismissSplash()
        return
      }
      if (splash || !(event.metaKey || event.ctrlKey)) return
      if (event.shiftKey && event.key.toLowerCase() === 'p') { event.preventDefault(); setPalette(value => !value); return }
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault()
        if (event.shiftKey) launchpad()
        else window.dispatchEvent(new Event('swarm:mission-focus'))
        return
      }
      switch (event.key) {
        case ',': event.preventDefault(); setSettings(true); break
        case 'b': event.preventDefault(); setRail(!rail); break
        // Cmd+/ prints as ⌘? on the keycap, so both characters are accepted.
        case '/': case '?': event.preventDefault(); setShortcuts(true); break
        // Shift is part of this one, and Shift rewrites the key to an uppercase
        // letter, so both spellings have to be listed.
        case 'f': case 'F':
          if (!event.shiftKey) return
          event.preventDefault(); setFocusMode(!focusMode); break
        case ']': event.preventDefault(); dock.current?.add('terminal', 'right'); break
        case '\\': event.preventDefault(); dock.current?.focus(); break
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [rail, settings, appLauncher, splash, focusMode, deleteRequest, closeRequest, palette, tools])
  useEffect(() => { const id = requestAnimationFrame(emitThemeChange); return () => cancelAnimationFrame(id) }, [theme])
  /* The camera body lives on <html> as inline custom properties, because
     Astryx's own `html[data-astryx-theme]` rule outranks a `[data-theme]`
     selector. Reading it here rather than in the theme object keeps the accent
     out of the Astryx token map, where it would be overwritten every render. */
  useEffect(() => {
    const wear = () => { applyBody(readBody()); emitThemeChange() }
    wear()
    window.addEventListener('swarm:body', wear)
    return () => window.removeEventListener('swarm:body', wear)
  }, [])
  /* The grid builder assigns runtimes, and it can only assign ones this machine
     can actually launch. One scan per session — `scan()` shares its in-flight
     promise, so the setup dialog asking at the same time costs no extra IPC —
     and a failure is not worth reporting: the rotation is already a safe
     fallback, and the cockpit never invents an agent that is not installed.
     A warn keeps startup diagnosable without changing that behavior. */
  useEffect(() => {
    let alive = true
    void scan().then(found => { if (alive) dock.current?.setRuntimes(runtimesFor(found.agents, runtimeRotation)) }).catch(error => console.warn('providers: startup scan failed, keeping runtime rotation fallback', error))
    return () => { alive = false }
  }, [])
  useEffect(() => {
    if (!projects.current || !window.swarm) return
    let cancelled = false
    void window.swarm.app.openProject(projects.current.path).catch(error => { if (!cancelled) { notify(`Project unavailable: ${String(error)}`); setSplash(true) } })
    return () => { cancelled = true }
  }, [projects.current?.path, notify])
  function guarded(action: () => void) {
    if (live.length && !window.confirm('This replaces the workspace and stops running sessions. Continue?')) return
    action()
  }
  function applyProject(next: Project): Promise<void> {
    if (transaction.current) return Promise.reject(new Error('A workspace is already opening.'))
    if (live.length && !window.confirm('Opening this workspace stops running sessions. Continue?')) return Promise.reject(new Error('Workspace change cancelled.'))
    return new Promise((resolve,reject) => { transaction.current = { resolve,reject }; setStaged(next) })
  }
  async function openKnownProject(next: Project): Promise<void> {
    if (openingProject || next.path === project?.path) return
    setOpeningProject(true)
    try {
      await window.swarm?.app.openProject(next.path)
      await applyProject({...next,updatedAt:Date.now()})
    } catch (error) { notify(String(error),'error') }
    finally { setOpeningProject(false) }
  }
  /**
   * Dismissing setup while a workspace switch is in flight used to strand the
   * promise: `finish()` stayed parked on an await that nothing would ever
   * settle, and the staged project sat in a ref forever. Closing the dialog is
   * a cancellation, so it settles as one.
   */
  function dismissSplash(): void {
    if (transaction.current) {
      const tx = transaction.current
      transaction.current = null
      setStaged(null)
      tx.reject(new Error('Setup was closed before the workspace opened.'))
    }
    setSplash(false)
  }
  function initialized(error?: Error) {
    if (!transaction.current || !staged) return
    const tx = transaction.current; transaction.current = null
    try {
      if (error) throw error
      setProjects(saveProject(staged)); setStaged(null); setSplash(false); tx.resolve()
    } catch (error) { setStaged(null); tx.reject(error instanceof Error ? error : new Error(String(error))) }
  }
  function saveNames(names: string[]) { saveSetting('presetNames', names); setSavedNames(names) }
  /** Inline beside the field, not only in a toast that goes away on its own. */
  function nameProblemWith(name: string): string {
    if (!name) return ''
    if (name.length > 60) return 'Layout names are at most 60 characters.'
    if (savedNames.includes(name)) return 'A saved layout already has that name.'
    return ''
  }
  function saveLayout() {
    const name = draftName.trim()
    const problem = !name ? 'Enter a name for this layout.' : nameProblemWith(name)
    setNameProblem(problem)
    if (problem) { notify(problem); return }
    try { dock.current?.save(name); saveNames([...new Set([...savedNames,name])]); setDraftName('') } catch (error) { notify(String(error), 'error') }
  }
  function removeLayout(name: string) {
    if (!window.confirm(`Delete layout “${name}”?`)) return
    try {
      // The name list follows storage, not the other way round: deleting a
      // layout that is not there must not quietly drop a name the user still has.
      if (dock.current?.remove(name)) saveNames(savedNames.filter(n => n !== name))
    } catch (error) { notify(String(error), 'error') }
  }
  function renameLayout(from: string, to: string) {
    const name = to.trim()
    const problem = nameProblemWith(name)
    if (problem) { notify(problem); return }
    try {
      // Same rule: a rename that did not happen must not rename the entry either.
      if (dock.current?.rename(from, name)) saveNames(savedNames.map(n => n === from ? name : n))
    } catch (error) { notify(String(error), 'error') }
  }
  function deleteAgent(panelId: string): void {
    const removed=dock.current?.removeAgent(panelId)
    if (removed === null || removed === undefined) return
    if (!project) return
    try {
      const agents=project.agents.filter((_agent,index)=>index !== removed-1)
      // Keep the dock instance (and every surviving live PTY) mounted while saving
      // the compacted setup for the next launch.
      const next=saveProject({...project,agents,updatedAt:project.updatedAt})
      setProjects(next)
    } catch (error) { notify(`Agent removed from this session, but its setup could not be saved: ${String(error)}`,'error') }
  }
  function requestDeleteSelectedAgents(panelIds: string[]): void {
    const requested = new Set(panelIds)
    const targets = agents.filter(agent => requested.has(agent.panel)).sort((a, b) => b.number - a.number)
    if (targets.length) setDeleteRequest({ kind: 'selected-agents', panelIds: targets.map(agent => agent.panel) })
  }
  function deleteSelectedAgents(panelIds: string[]): void {
    const requested = new Set(panelIds)
    const targets = agents.filter(agent => requested.has(agent.panel)).sort((a, b) => b.number - a.number)
    const removedNumbers: number[] = []
    for (const target of targets) {
      try {
        const removed = dock.current?.removeAgent(target.panel)
        if (removed !== null && removed !== undefined) removedNumbers.push(removed)
      } catch (error) {
        notify(`Could not remove one selected agent: ${String(error)}`, 'error')
      }
    }
    if (!removedNumbers.length || !project) return
    try {
      const removed = new Set(removedNumbers)
      const next = saveProject({ ...project, agents: project.agents.filter((_agent, index) => !removed.has(index + 1)), updatedAt: project.updatedAt })
      setProjects(next)
    } catch (error) { notify(`Agents were removed, but the workspace setup could not be saved: ${String(error)}`, 'error') }
  }
  function confirmSelectedAgentRemoval(): void {
    if (deleteRequest?.kind !== 'selected-agents') return
    deleteSelectedAgents(deleteRequest.panelIds)
    setDeleteRequest(null)
  }
  async function deleteSwarm(): Promise<void> {
    const next={completed:false,current:null,recent:projects.recent.filter(item=>item.path !== project?.path)}
    try { saveSetting('projects',next) }
    catch (error) { throw new Error(`Could not save the deletion: ${String(error)}`) }
    try {
      const run=await window.swarm?.runs.current()
      if (run && ['planning','awaiting_approval','running','paused','reviewing'].includes(run.status)) await window.swarm?.runs.cancel(run.id)
    } catch (error) {
      try { saveSetting('projects',projects) } catch { /* retain the original failure below */ }
      throw new Error(`Could not stop the active swarm: ${String(error)}`)
    }
    dock.current?.clearSwarm()
    setProjects(next);setStaged(null);setSplash(true);setDeleteRequest(null)
  }
  async function finishClose(shouldClose: boolean, deleteBeforeClose = false): Promise<void> {
    try {
      if (deleteBeforeClose) await deleteSwarm()
      setCloseRequest(null)
      await window.swarm?.window.completeClose(shouldClose)
    } catch (error) { notify(String(error),'error') }
  }
  const setup = () => { setPalette(false); setTools(null); setSettings(false); setAppLauncher(false); setShortcuts(false); setSplash(true) }
  const commands = [
    {id:'task',label:'Write or steer a task',run:() => window.dispatchEvent(new Event('swarm:mission-focus')),group:'Workspace'},
    {id:'local-shell',label:'Add local shell',run:() => dock.current?.addAgent('zsh'),group:'Agents'},
    {id:'launchpad',label:isWindows() ? 'Open agent and window launcher' : 'Open agent and macOS app launcher',run:() => launchpad(),group:'Agents & apps'},
    {id:'screensaver',label:'Start screensaver',run:() => setScreensaver(true),group:'View'},
    {id:'snapshot',label:'Save workspace snapshot…',run:() => void window.swarm?.app.snapshot().then(path => { if (path) notify(`Snapshot saved to ${path}`) }).catch(error => notify(String(error),'error')),group:'View'},
    {id:'project',label:'Open or create project',run:setup,group:'Workspace'},
    {id:'navigation',label:rail ? 'Collapse navigation':'Expand navigation',run:() => setRail(!rail),group:'View'},
    {id:'focus',label:focusMode ? 'Leave focus mode':'Enter focus mode',run:() => setFocusMode(!focusMode),group:'View'},
    {id:'layout-grid',label:'Arrange panes in a 2 × 2 grid',run:() => guarded(() => dock.current?.grid(2,2)),group:'Layouts'},
    ...(['Resources','Stats','Recovery','Changes','Connections'] as WorkspaceToolsSection[]).map(section => ({id:`tools:${section}`,label:`${section === 'Connections' ? 'Provider diagnostics':section === 'Changes' ? 'Review agent changes':section === 'Recovery' ? 'Recover interrupted runs':section === 'Stats' ? 'Swarm stats':'Resource usage and run limits'}`,run:() => openTool(section),group:'Workspace tools'})),
    {id:'usage',label:'Show token usage',run:() => {setRightPanel('Usage');setRightOpen(true)},group:'Workspace tools'},
    {id:'right-sidebar',label:rightOpen ? 'Hide right sidebar':'Show right sidebar',run:() => setRightOpen(!rightOpen),group:'View'},
    ...['Interface','Appearance','Connections','Terminal','Keyboard shortcuts','Layout Defaults'].map(section => ({id:`settings:${section}`,label:`Settings: ${section}`,run:() => {setSettingsSection(section);setSettings(true)},group:'Settings'})),
    ...agents.map(agent => ({id:`agent:${agent.id}`,label:`Jump to agent ${agent.number}: ${agent.name || agent.preset}`,run:() => {if (!dock.current?.reveal(agent.panel)) notify('This agent pane is no longer available.','error')},group:'Open agents'})),
    ...savedNames.map(name => ({id:`layout:${name}`,label:`Load layout: ${name}`,run:() => guarded(() => dock.current?.load(name)),group:'Saved layouts'}))
  ]
  const commandKey = commands.map(command => `${command.id}:${command.label}`).join('\n')
  const commandSource = useMemo(() => createStaticSource(commands.map(command => ({id:command.id,label:command.label,auxiliaryData:{group:command.group}}))),[commandKey])
  const quickActions: QuickAction[] = [
    ...presets.map(item => ({ group: 'Agents', label: item.label, onSelect: () => dock.current?.addAgent(item.id) })),
    { group: 'Programs', label: isWindows() ? 'Launchpad' : 'Mac Apps', onSelect: () => launchpad() },
    { group: 'Programs', label: 'Models', onSelect: () => { setProgramTarget(null); setLauncherTab('Models'); setAppLauncher(true) } },
    { group: 'Workspace', label: 'Open or create project…', onSelect: setup },
    { group: 'Workspace', label: 'Remove workspace setup…', destructive: true, onSelect: () => setDeleteRequest({ kind: 'swarm' }) }
  ]
  const liveShader = isReactiveShader(prefs.shaderStyle)
  const twilight = prefs.splashNightMode
  return <Theme theme={theme} mode="dark"><WorkspaceContext.Provider value={{ directory: project?.path ?? '', notify }}>
    {twilight && <div data-twilight-backdrop aria-hidden="true">
      <SplashLandscape night />
      {liveShader && <SplashShader />}
    </div>}
    {/* Dockview stays mounted so a staged project can finish initializing. */}
    <VStack data-twilight-workspace={twilight ? 'true' : undefined} inert={splash} aria-hidden={splash} style={{position:'absolute',inset:0,visibility:splash ? 'hidden':'visible',opacity:splash ? 0:1}}>
    <a className="skip-link" href="#swarm-workspace">Skip to workspace</a>
    <AppShell height="fill" variant={twilight ? 'section' : 'surface'} style={twilight ? { background: 'transparent' } : undefined} contentPadding={0} mobileNav={{ breakpoint: 'none' }}
      topNav={<HStack data-window-drag data-workspace-header height="var(--swarm-header-height)" paddingInline={2} gap={1.5} vAlign="center" style={{ borderBottom: 'var(--border-width) solid var(--color-border)',background:'var(--color-spring-glass)',minWidth:0 }}>
        {!splash && (!liveShader || (!twilight && panelCount > 0)) && <SplashShader variant="chrome" />}
        <HStack data-window-controls gap={1} paddingInlineEnd={1} style={{flexShrink:0}}>
          <IconButton label="Close window" variant="ghost" size="sm" icon={<X />} onClick={() => window.swarm?.window.close()} />
          <IconButton label="Minimize window" variant="ghost" size="sm" icon={<Minus />} onClick={() => window.swarm?.window.minimize()} />
          <IconButton label="Maximize window" variant="ghost" size="sm" icon={<Expand />} onClick={() => window.swarm?.window.maximize()} />
        </HStack>
        <IconButton data-navigation-toggle label="Toggle navigation" aria-expanded={rail} variant="ghost" size="sm" icon={<PanelLeft />} onClick={() => setRail(!rail)} />
        <Button data-project-switcher label={project?.name ?? 'Choose project'} variant="ghost" icon={<FolderOpen />} onClick={setup} style={{minWidth:0,maxWidth:'var(--swarm-project-rail)'}} />
        {project?.path && <Text data-project-path aria-label="Project directory path" type="supporting" color="secondary" style={{minWidth:0,maxWidth:'min(26vw, 360px)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{project.path}</Text>}
        <StackItem size="fill" />
        {recoveryCount > 0 && <Button label={`${recoveryCount} interrupted run${recoveryCount === 1 ? '' : 's'}`} variant="ghost" size="sm" onClick={() => openTool('Recovery')} />}
        <IconButton data-right-toggle label="Toggle usage and tools sidebar" aria-expanded={rightOpen} tooltip="Usage & tools" icon={<PanelRight />} variant="ghost" onClick={() => setRightOpen(!rightOpen)} />
      </HStack>}

      sideNav={<VStack height="100%" style={{display:rail && !focusMode ? 'flex':'none'}}><Sidebar project={project} projects={[...(project ? [project]:[]),...projects.recent.filter(item => item.path !== project?.path)]} opening={openingProject} onOpenProject={next => void openKnownProject(next)} onSetup={setup} onSettings={(section='Interface')=>{setSettingsSection(section);setSettings(true)}} onDeleteSelectedAgents={requestDeleteSelectedAgents} onReveal={id => dock.current?.reveal(id) ?? false} onMoveBefore={(panelId, targetId) => dock.current?.moveBefore(panelId, targetId) ?? false} /></VStack>}>
      <HStack height="100%" width="100%" style={{position:'relative',minWidth:0}} vAlign="stretch">
      <VStack as="section" aria-label="Workspace" id="swarm-workspace" tabIndex={-1} height="100%" style={{flex:1,minWidth:0,position:'relative',isolation:'isolate',overflow:'hidden',background:'var(--color-background-body)'}} data-swarm-workspace>
        {!splash && !twilight && liveShader && panelCount === 0 && <SplashShader variant="chrome" />}
        {!splash && !twilight && prefs.flowerEnabled && <AsciiFlower paused={panelCount > 0} />}
        <StackItem size="fill" style={{ minHeight: 0, overflow: 'hidden',position:'relative',zIndex:1 }}><DockLayout key={project ? `${project.path}:${project.updatedAt}` : 'scratch'} ref={dock} project={project} onInitialized={initialized} onPanelCount={setPanelCount} onOpenProject={setup} onAddAgent={() => dock.current?.addAgent(prefs.defaultHarness)} /></StackItem>
        {!focusMode && <VStack as="section" aria-label="Task composer" data-dispatch-dock><CommandDeck onAssignments={run => dock.current?.assignments(run)} onOpenHarness={command=>dock.current?.addAgent(command as AgentPreset)}/></VStack>}
      </VStack>
      <RightSidebar showRail={!focusMode} open={rightOpen && !focusMode} onOpenChange={setRightOpen} panel={rightPanel} onPanel={setRightPanel} section={tools} onSection={setTools} onSettings={section => {setSettingsSection(section);setSettings(true)}} actions={quickActions} />
      </HStack>
    </AppShell>
    </VStack>
    {!splash && toast && <HStack role={toast.tone === 'error' ? 'alert' : 'status'} aria-live={toast.tone === 'error' ? 'assertive' : 'polite'} padding={3} gap={3}
      onPointerEnter={() => holdToast(true)} onPointerLeave={() => holdToast(false)} onFocus={() => holdToast(true)} onBlur={() => holdToast(false)}
      style={{ position: 'fixed', bottom: 'var(--spacing-4)', right: 'var(--spacing-4)', zIndex: 100, background: 'var(--color-background-popover)', border: `var(--border-width) solid ${toast.tone === 'error' ? 'var(--color-error)' : 'var(--color-border)'}`, borderRadius: 'var(--radius-container)' }}>
      <Text>{toast.message}</Text>
      <IconButton label="Dismiss notification" icon={<X />} variant="ghost" onClick={() => setToast(null)} />
    </HStack>}
    {palette && !splash && <CommandPalette data-spring-dialog isOpen label="Workspace commands" onOpenChange={setPalette} searchSource={commandSource} onValueChange={id => {setPalette(false);commands.find(command => command.id === id)?.run()}} />}
    <Suspense fallback={null}>
    {settings && <Settings initialSection={settingsSection} savedNames={savedNames} draftName={draftName} nameProblem={nameProblem} grid={grid} swarmSize={swarmSize} onClose={() => setSettings(false)} onSetup={setup} project={project} onDraftName={value => { setDraftName(value); setNameProblem('') }} onGrid={setGrid} onSwarmSize={setSwarmSize} onPreset={id => guarded(() => { dock.current?.preset(id); setSettings(false) })} onGridApply={() => guarded(() => { dock.current?.grid(grid.columns,grid.rows); setSettings(false) })} onSwarmApply={() => guarded(() => { dock.current?.swarm(swarmSize); setSettings(false) })} onSplit={side => { dock.current?.add('terminal',side); setSettings(false) }} onAddTab={() => { dock.current?.add('terminal','within'); setSettings(false) }} onFocus={() => { dock.current?.focus(); setSettings(false) }} onSave={saveLayout} onLoad={name => guarded(() => { dock.current?.load(name); setSettings(false) })} onResume={() => guarded(() => { dock.current?.resume(); setSettings(false) })} onRemove={removeLayout} onRename={renameLayout} />}
    {appLauncher && <AppLauncher initialTab={launcherTab} onAgent={(preset,model) => { if (programTarget) { if (live.some(agent => agent.panel === programTarget) && !window.confirm('Changing this program stops its running session. Continue?')) return; dock.current?.replaceProgram(programTarget,{preset,model,task:'',custom:prefs.defaultCommand}) } else dock.current?.addAgent(preset,model) }} onMirror={native => { if (programTarget) { if (live.some(agent => agent.panel === programTarget) && !window.confirm('Changing this program stops its running session. Continue?')) return; dock.current?.replaceProgram(programTarget,native) } else dock.current?.addNative(native) }} onClose={() => setAppLauncher(false)} />}
    {shortcuts && <ShortcutSheet onClose={() => setShortcuts(false)} />}
    </Suspense>
    {splash && <Suspense fallback={null}><SplashScreen projects={projects} onApply={async next => { await applyProject(next); setStartPending(true) }} onSkip={dismissSplash} /></Suspense>}
    {deleteRequest?.kind === 'swarm' && <SwarmActionDialog title="Remove agents from this workspace?" description={`Remove ${agents.length} agent${agents.length === 1 ? '' : 's'} and their panes?`} note="Project files stay untouched. The saved agent setup and recent-project entry will be removed." actions={[{label:'Remove agents',destructive:true,onSelect:()=>{void deleteSwarm().catch(error=>notify(String(error),'error'))}}]} onCancel={()=>setDeleteRequest(null)} />}
    {deleteRequest?.kind === 'agent' && <SwarmActionDialog title={`Remove agent ${String(deleteRequest.number).padStart(2,'0')}?`} description="Stop this agent and remove its pane. Other agents keep running." note="Project files are not changed." actions={[{label:'Remove agent',destructive:true,onSelect:()=>{deleteAgent(deleteRequest.panelId);setDeleteRequest(null)}}]} onCancel={()=>setDeleteRequest(null)} />}
    {deleteRequest?.kind === 'selected-agents' && <SwarmActionDialog title={`Remove ${deleteRequest.panelIds.length} selected agent${deleteRequest.panelIds.length === 1 ? '' : 's'}?`} description={`Stop ${deleteRequest.panelIds.length} agent session${deleteRequest.panelIds.length === 1 ? '' : 's'} and remove their panes. Other agents keep running.`} note="Project files are not changed." actions={[{label:`Remove ${deleteRequest.panelIds.length} agent${deleteRequest.panelIds.length === 1 ? '' : 's'}`,destructive:true,onSelect:confirmSelectedAgentRemoval}]} onCancel={()=>setDeleteRequest(null)} />}
    {closeRequest && <SwarmActionDialog title={closeRequest.quit ? 'Quit the app?' : 'Close the app?'} description={`${live.length} running agent${live.length === 1 ? '' : 's'} will stop when the app closes.`} note="Keep agents saves the current setup for next time. Remove agents clears it from this project; project files are never deleted." actions={[
      {label:closeRequest.quit ? 'Quit · keep agents' : 'Close · keep agents',onSelect:()=>{void finishClose(true,false)}},
      {label:closeRequest.quit ? 'Remove agents & quit' : 'Remove agents & close',destructive:true,onSelect:()=>{void finishClose(true,true)}}
    ]} onCancel={()=>{setCloseRequest(null);void window.swarm?.window.completeClose(false)}} />}
    {screensaver && <Screensaver summary={agents.length ? `${working} of ${agents.length} agents working${waiting ? ` · ${waiting} waiting on you` : ''}` : 'No agents running'} onWake={wake} />}
    <LaunchIntro />
  </WorkspaceContext.Provider></Theme>
}
