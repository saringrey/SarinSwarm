import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import PaneWallpaper from './PaneWallpaper'
import { WebglAddon } from '@xterm/addon-webgl'
import { Icons } from '../lib/icons'
const {Play, RotateCcw, Eraser, Square, AppWindow, X, ChevronDown, ChevronUp, Ellipsis, SlidersHorizontal, Trash2} = Icons
import type { IDockviewPanelProps } from 'dockview-react'
import { agentStatus, presets, sessions, type AgentPreset, type SessionState } from '../lib/sessions'
import { useRun } from '../lib/automation'
import { HStack, VStack, StackItem, Text, TextInput, Selector, StatusDot, DropdownMenu } from '@astryxdesign/core'
import { getPreferences, subscribePreferences, terminalFonts } from '../lib/preferences'
import { cssVar, onThemeChange } from '../lib/theme'
import { useWorkspace } from '../lib/workspace'
import { connectedProviders } from '../lib/providers'
import { createFitScheduler } from '../lib/fit-scheduler'
import IconButton from './ui/animated-icon-button'
import PaneCustomization from './PaneCustomization'
import {usePaneAppearance,paneAccent,paneBackground,paneGlow,paneShowsThrough,luminance,normalizePane,type PaneAppearance} from '../lib/pane-appearance'
import PaneStatusStrip from './PaneStatusStrip'
import { onPtyData, onPtyExit } from '../lib/pty-router'

/**
 * `task` is the brief this agent was composed with. It is not a launch flag: it
 * is TYPED into the CLI once the CLI has a prompt, exactly as a person would,
 * because every one of these agents is interactive and none of them share a
 * non-interactive flag.
 */
export interface TerminalParams { preset?: AgentPreset; number?: number; custom?: string; task?: string; model?: string; appearance?: PaneAppearance; /** Run once on open (sign-in panes); cleared so a restored layout never re-runs it. */ autostart?: boolean; /** Own git worktree and branch, created on first launch and reused after. */ isolated?: boolean; worktree?: string; branch?: string }

/** xterm cannot read the cascade, so its palette is sampled from the live tokens. */
function terminalTheme(appearance: PaneAppearance) {
  // At night an uncoloured pane takes the moonlit indigo of the glass around it.
  const background = paneBackground(appearance) || (getPreferences().splashNightMode ? '#0d0b1d' : cssVar('--bg', '#060606'))
  const light = /^#[0-9a-f]{6}$/i.test(background) && luminance(background) > 0.48
  return {
    // A pane that shows through draws no background of its own: the pane behind it is the background.
    background: paneShowsThrough(appearance) ? '#00000000' : background,
    foreground: appearance.wallpaper !== 'none' ? '#f5f5f5' : /^#[0-9a-f]{6}$/i.test(background) ? light ? '#161616' : '#f5f5f5' : cssVar('--fg', '#f5f5f5'),
    cursor: appearance.accent === 'custom' ? appearance.accentColor : cssVar('--accent', '#f5f5f5'),
    selectionBackground: cssVar('--accent-line', 'rgb(56 189 248 / 0.46)'),
    black: '#0d1a22', red: '#f4796b', green: '#5fce9a', yellow: '#e5bd63',
    blue: '#69a9e0', magenta: '#b294dd', cyan: '#5cc8cf', white: '#dfeaf0',
    brightBlack: '#8ba7b8', brightWhite: '#f2f8fb'
  }
}
export type TerminalTheme = ReturnType<typeof terminalTheme>

export default function AgentTerminal({ api, params }: IDockviewPanelProps<TerminalParams>) {
  const host = useRef<HTMLDivElement>(null)
  const night = useSyncExternalStore(subscribePreferences, () => getPreferences().splashNightMode)
  const terminal = useRef<Terminal | null>(null)
  const fit = useRef<FitAddon | null>(null)
  const running = useRef(false)
  const starting = useRef(false)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const alive = useRef(true)
  const lastOutput = useRef(0)
  const lastActivityAt = useRef<number | undefined>(undefined)
  const lastOutputAt = useRef<number | undefined>(undefined)
  const outputChars = useRef(0)
  const currentState = useRef<SessionState>('ready')
  const currentExitCode = useRef<number | undefined>(undefined)
  const [id] = useState(() => `session-${crypto.randomUUID()}`)
  const { preset = 'zsh', custom = '', task = '', model = '' } = params
  const [state, setState] = useState<SessionState>('ready')
  const [exitCode, setExitCode] = useState<number>()
  const [startedAt, setStartedAt] = useState<number>()
  const run = useRun()
  const presentation = agentStatus({ id, state, exitCode }, run)
  const StatusIcon = Icons[presentation.icon]
  const {appearance,patch,customizing,setCustomizing}=usePaneAppearance(api,params.appearance)
  const controlsCollapsed=appearance.collapsed
  const { directory, notify } = useWorkspace()
  const name = `Agent ${params.number || 1}`
  const title=appearance.title || name
  const number = params.number || 1
  const viewport = () => ({
    cols: Math.min(500, Math.max(2, terminal.current!.cols)),
    rows: Math.min(300, Math.max(1, terminal.current!.rows))
  })
  const status = (next: SessionState, code?: number) => {
    if (!alive.current) return
    if (currentState.current === next && currentExitCode.current === code) return
    currentState.current = next; currentExitCode.current = code
    setState(next); setExitCode(code)
    sessions.update(id, { state: next, exitCode: code })
  }
  useEffect(() => {
    alive.current = true
    const prefs = getPreferences()
    const term = new Terminal({
      cursorBlink: (appearance.cursorBlink ?? prefs.cursorBlink) && !prefs.reducedMotion, cursorStyle: appearance.cursorStyle ?? prefs.cursorStyle, fontSize: appearance.fontSize ?? prefs.fontSize, lineHeight: appearance.lineHeight ?? prefs.lineHeight,
      fontFamily: terminalFonts[appearance.fontFamily === 'inherit' ? prefs.fontFamily:appearance.fontFamily], scrollback: appearance.scrollback ?? prefs.scrollback,
      allowTransparency: true,
      theme: terminalTheme(appearance)
    })
    terminal.current = term
    const fitAddon = new FitAddon(); fit.current = fitAddon; term.loadAddon(fitAddon)
    const element = host.current!
    term.open(element)
    // Chromium allows only ~16 live WebGL contexts, so a pane holds one only while
    // it is visible; hidden panes fall back to the DOM renderer until shown again.
    let webgl: WebglAddon | undefined
    const attachGpu = () => {
      if (webgl) return
      try {
        const addon = new WebglAddon()
        addon.onContextLoss(() => { if (webgl === addon) webgl = undefined; addon.dispose(); term.refresh(0, Math.max(0, term.rows - 1)) })
        term.loadAddon(addon)
        webgl = addon
      } catch { /* xterm's built-in renderer remains available. */ }
    }
    const releaseGpu = () => { const addon = webgl; webgl = undefined; addon?.dispose() }
    if (api.isVisible) attachGpu()
    const gpuVisibility = api.onDidVisibilityChange(event => event.isVisible ? attachGpu() : releaseGpu())
    term.writeln(window.swarm
      ? '\x1b[2mReady. Press play to start.\x1b[0m'
      : '\x1b[2mPTY requires the desktop app.\x1b[0m')
    const scheduler = createFitScheduler({
      visible: () => Boolean(host.current?.clientWidth && host.current.clientHeight),
      fit: () => fitAddon.fit(),
      notify: () => { if (running.current) void window.swarm?.pty.resize({ id, ...viewport() }).catch(error => notify(String(error))) },
    })
    const observer = new ResizeObserver(scheduler.schedule); observer.observe(element)
    const visibility = api.onDidVisibilityChange(scheduler.schedule)
    const input = term.onData(data => {
      if (running.current) {
        const now = Date.now()
        sessions.focus(id); lastOutput.current = now; lastActivityAt.current = now
        if (currentState.current !== 'active') status('active')
        void window.swarm?.pty.write({ id, data }).catch(error => notify(String(error)))
      }
    })
    const focus = () => sessions.focus(id)
    element.addEventListener('focusin', focus)
    sessions.register({ id, panel: api.id, name, number, preset, state: 'ready', task, model })
    const offData = onPtyData(id, data => {
      term.write(data)
      if (data.length) {
        const now = Date.now()
        lastOutput.current = now; lastActivityAt.current = now; lastOutputAt.current = now
        outputChars.current += data.length
        if (currentState.current !== 'active') status('active')
      }
    })
    const offExit = onPtyExit(id, event => {
      running.current = false; status('exited', event.exitCode)
      sessions.update(id, { pid: undefined, endedAt: Date.now() })
      term.writeln(`\r\n\x1b[2m[session exited · code ${event.exitCode}]\x1b[0m`)
    })
    // Publish activity only when it changed: an idle pane no longer re-renders every session listener every two seconds.
    let published = ''
    const interval = setInterval(() => {
      if (!running.current) return
      if (Date.now() - lastOutput.current > 4000 && currentState.current !== 'idle') status('idle')
      const activity = `${lastActivityAt.current}:${lastOutputAt.current}:${outputChars.current}`
      if (activity === published) return
      published = activity
      sessions.update(id, { lastActivityAt: lastActivityAt.current, lastOutputAt: lastOutputAt.current, outputChars: outputChars.current })
    }, 2000)
    // The palette lives in CSS, so a theme or glass change has to be pushed in.
    const offTheme = onThemeChange(() => term.options.theme = terminalTheme(normalizePane(api.getParameters().appearance)))
    const offPrefs = subscribePreferences(() => {
      const p = getPreferences(), pane = normalizePane(api.getParameters().appearance)
      term.options.fontSize = pane.fontSize ?? p.fontSize; term.options.lineHeight = pane.lineHeight ?? p.lineHeight
      term.options.fontFamily = terminalFonts[pane.fontFamily === 'inherit' ? p.fontFamily:pane.fontFamily]; term.options.scrollback = pane.scrollback ?? p.scrollback
      term.options.cursorStyle = pane.cursorStyle ?? p.cursorStyle; term.options.cursorBlink = (pane.cursorBlink ?? p.cursorBlink) && !p.reducedMotion
      term.options.theme = terminalTheme(pane)
      scheduler.schedule()
    })
    scheduler.schedule()
    return () => {
      alive.current = false; running.current = false
      clearInterval(interval); offData(); offExit(); gpuVisibility.dispose(); releaseGpu(); offTheme(); offPrefs(); observer.disconnect(); visibility.dispose(); input.dispose(); scheduler.cancel()
      element.removeEventListener('focusin', focus)
      queue.current = queue.current.then(() => window.swarm?.pty.kill({ id })).catch(error => notify(String(error)))
      sessions.remove(id); term.dispose(); terminal.current = null
    }
    // The dock panel owns one terminal; changing runtime never remounts its PTY.
  }, [api, id])
  useEffect(()=>{
    const term=terminal.current,p=getPreferences()
    if(term) {
      term.options.fontSize=appearance.fontSize ?? p.fontSize
      term.options.lineHeight=appearance.lineHeight ?? p.lineHeight
      term.options.fontFamily=terminalFonts[appearance.fontFamily==='inherit' ? p.fontFamily:appearance.fontFamily]
      term.options.scrollback=appearance.scrollback ?? p.scrollback
      term.options.cursorStyle=appearance.cursorStyle ?? p.cursorStyle
      term.options.cursorBlink=(appearance.cursorBlink ?? p.cursorBlink) && !p.reducedMotion
      term.options.theme=terminalTheme(appearance)
      fit.current?.fit()
    }
    api.setTitle(title);sessions.update(id,{name:title,number})
  },[appearance.accent,appearance.accentColor,appearance.backgroundColor,appearance.backgroundOpacity,appearance.wallpaper,appearance.cursorBlink,appearance.cursorStyle,appearance.fontFamily,appearance.fontSize,appearance.lineHeight,appearance.scrollback,title,name,number])
  useEffect(()=>{
    const start=()=>{if(!running.current && !starting.current) launch()}
    window.addEventListener('swarm:start',start)
    return()=>window.removeEventListener('swarm:start',start)
  },[preset,custom,task,model,directory,params.isolated,params.worktree,params.branch])
  useEffect(()=>{
    if(!params.autostart) return
    api.updateParameters({...params,autostart:false})
    launch()
  },[])
  const options=<DropdownMenu menuWidth={256} alignment="end" hasChevron={false} button={{label:`${name} pane options`,isIconOnly:true,icon:<Ellipsis/>,variant:'ghost',size:'sm'}} items={[
    {label:'Agent customization',icon:SlidersHorizontal,onClick:()=>setCustomizing(true)},
    {label:'Change program',icon:AppWindow,onClick:()=>window.dispatchEvent(new CustomEvent('swarm:program',{detail:api.id}))},
    {type:'divider'},
    {label:'Clear buffer',icon:Eraser,onClick:()=>terminal.current?.clear()},
    {label:'Remove agent',icon:Trash2,onClick:()=>window.dispatchEvent(new CustomEvent('swarm:delete-agent',{detail:{panelId:api.id,number}}))},
    {label:'Stop session',icon:Square,isDisabled:!running.current,onClick:kill}
  ]}/>
  function launch(): void {
    if(starting.current) return
    if (!window.swarm) { notify('Native agents require the desktop app.'); return }
    if (preset === 'custom' && (!custom.trim() || custom.length > 8192 || /[\r\n\x00-\x08\x0b-\x1f\x7f]/.test(custom))) { notify('Enter a single-line custom command.'); return }
    starting.current=true;status('starting')
    queue.current = queue.current.then(async () => {
      await window.swarm!.pty.kill({ id })
      if (!alive.current) return
      running.current = false
      lastOutput.current = 0; lastActivityAt.current = undefined; lastOutputAt.current = undefined; outputChars.current = 0
      sessions.update(id, { pid: undefined, startedAt: undefined, endedAt: undefined, lastActivityAt: undefined, lastOutputAt: undefined, outputChars: 0 })
      terminal.current?.reset(); fit.current?.fit()
      const term = terminal.current!
      let cwd = directory || undefined
      if (params.isolated && directory) {
        const tree = await window.swarm!.git.worktree({ cwd: directory, name: `agent-${number}`, existing: params.worktree })
        if (tree) {
          if (tree.path !== params.worktree) api.updateParameters({ ...params, worktree: tree.path, branch: tree.branch })
          cwd = tree.path
        } else {
          if (params.worktree || params.branch) api.updateParameters({ ...params, worktree: undefined, branch: undefined })
          term.writeln('Git isolation is unavailable. This agent will use the shared project folder.')
        }
      }
      if (!alive.current) return
      let command = preset === 'custom' ? custom.trim() : presets.find(item => item.id === preset)?.command
      if (command && model && /^[a-zA-Z0-9._/:+-]+$/.test(model)) command += ` --model '${model}'`
      // The shell starts the program itself where it can; only then is nothing typed at a prompt.
      const processInfo = await window.swarm!.pty.spawn({ id, cwd, enabledProviderIds: connectedProviders(), ...(command ? { command } : {}), ...viewport() })
      if (!alive.current) { await window.swarm!.pty.kill({ id }); return }
      const startedAt = Date.now()
      setStartedAt(startedAt)
      running.current = true; lastOutput.current = startedAt; lastActivityAt.current = startedAt
      sessions.update(id, { pid: processInfo.pid, startedAt, endedAt: undefined, lastActivityAt: startedAt, lastOutputAt: undefined, outputChars: 0 })
      status('active')
      if (command && !processInfo.launched) await window.swarm!.pty.write({ id, data: `${command}\r` })
      // The brief is only useful once the CLI has a prompt to receive it. The
      // terminal prints its banner, paints, and settles; typing into that gap
      // is what drops half a prompt on the floor, so wait for the quiet.
      const brief = task.trim()
      if (brief) {
        await settled()
        if (alive.current) {
          await window.swarm!.pty.write({ id, data: `${brief}\r` })
          sessions.update(id, { task: brief })
        }
      }
      term.focus()
    }).catch(error => { running.current = false; sessions.update(id, { pid: undefined, endedAt: Date.now() }); status('error'); terminal.current?.writeln(`\r\n\x1b[31m[launch failed]\x1b[0m ${String(error)}`); notify(String(error)) }).finally(()=>{starting.current=false})
  }
  /**
   * Resolves when the PTY has been quiet for QUIET_MS, or after DEADLINE_MS.
   * Bounded on both sides: a CLI that never goes quiet must not hold the launch
   * open forever, and one that prints nothing must not hang on the first tick.
   */
  async function settled(): Promise<void> {
    const QUIET_MS = 650
    const DEADLINE_MS = 9000
    const started = Date.now()
    let last = lastOutput.current
    let quiet = 0
    while (alive.current && Date.now() - started < DEADLINE_MS) {
      await new Promise(resolve => window.setTimeout(resolve, 140))
      const now = lastOutput.current
      if (now !== last) { last = now; quiet = 0; continue }
      quiet += 140
      if (quiet >= QUIET_MS) return
    }
  }

  function kill(): void {
    queue.current = queue.current.then(() => window.swarm?.pty.kill({ id })).catch(error => notify(String(error)))
  }
  return <VStack as="section" data-agent-pane={api.id} height="100%" aria-label={`${name} terminal`} style={{ background: paneBackground(appearance) || (night ? 'var(--twilight-pane)' : 'var(--well)'), minWidth: 0,borderInlineStart:`var(--border-width) solid ${paneAccent(appearance)}`,boxShadow:appearance.glow ? `inset 0 0 ${appearance.glow}px color-mix(in srgb, ${paneGlow(appearance)} 24%, transparent)` : undefined }}>
    <VStack id={`${id}-controls`} style={{ display: controlsCollapsed ? 'none' : 'flex', flexShrink: 0 }}>
    <HStack padding={2} gap={2} data-pane-drag={api.id} style={{ cursor: 'grab', borderBottom: 'var(--border-width) solid var(--color-border)' }}>
      <Text type="code" color="secondary">{String(number).padStart(2,'0')}</Text>
      <Selector label={`${name} runtime`} isLabelHidden size="sm" width="min(34%, 180px)" value={preset} options={[{type:'section',label:'Shells & agents',options:presets.map(p=>({value:p.id,label:p.label}))},{type:'section',label:'Programs',options:[{value:'mac-apps',label:'Mac Apps'}]}]} isDisabled={state === 'starting'} onChange={v => { if(v==='mac-apps') {window.dispatchEvent(new CustomEvent('swarm:program',{detail:api.id}));return} const next = v as AgentPreset; sessions.update(id, {preset:next,model:undefined}); api.updateParameters({...params,preset:next,model:undefined}) }} />
      {appearance.title && <Text weight="medium">{title}</Text>}
      {model && <Text type="supporting" color="secondary" aria-label={`Model ${model}`} style={{maxWidth:'25%',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{model.split('/').at(-1)}</Text>}
      <StackItem size="fill" /><HStack data-agent-status={presentation.label} gap={1} vAlign="center"><StatusDot variant={presentation.variant} icon={<StatusIcon />} label={presentation.label} /><Text type="supporting" color="secondary">{presentation.label}</Text></HStack>
      <IconButton size="sm" variant="ghost" label={`${name} ${running.current ? 'restart' : 'launch'}`} tooltip={running.current ? 'Restart session' : 'Start session'} icon={running.current ? <RotateCcw /> : <Play />} onClick={launch} isDisabled={state === 'starting'} />
      {options}
      <IconButton size="sm" variant="ghost" label={`Close ${name}`} icon={<X />} onClick={() => void api.close()} />
    </HStack>
    <VStack padding={2} gap={1}><TextInput size="sm" label={`${name} brief`} isLabelHidden value={task} placeholder="Give this agent a brief…" onChange={v => { const next = v.slice(0,400); sessions.update(id,{task:next}); api.updateParameters({...params,task:next}) }} />
      {preset === 'custom' && <TextInput size="sm" label={`${name} custom command`} value={custom} onChange={v => api.updateParameters({...params,custom:v.slice(0,8192)})} />}
    </VStack>
    </VStack>
    <StackItem size="fill" style={{ minHeight: 0, overflow: 'hidden', padding: `var(--spacing-${appearance.padding==='tight' ? '1':appearance.padding==='roomy' ? '4':'2'})` }}>
      <div className="pane-terminal-surface" data-pane-through={paneShowsThrough(appearance) || undefined}>
        {appearance.wallpaper !== 'none' && <PaneWallpaper wallpaper={appearance.wallpaper} strength={appearance.wallpaperStrength} />}
        <VStack height="100%" ref={host} style={{ position: 'relative' }} />
      </div>
    </StackItem>
    <HStack paddingInline={3} paddingBlock={1} gap={2} style={{ flexShrink: 0 }}>
      {controlsCollapsed && <><Text type="code" color="secondary">{String(number).padStart(2,'0')}</Text><HStack data-agent-status={presentation.label} gap={1} vAlign="center"><StatusDot variant={presentation.variant} icon={<StatusIcon />} label={presentation.label} /><Text type="supporting" color="secondary">{presentation.label}</Text></HStack></>}
      <StackItem size="fill" /><PaneStatusStrip startedAt={startedAt} running={state === 'active' || state === 'idle' || state === 'starting'} branch={params.branch} />
      {controlsCollapsed && options}
      <IconButton size="sm" variant="ghost" label={`${name} ${controlsCollapsed ? 'show' : 'hide'} controls`} tooltip={controlsCollapsed ? 'Show pane controls' : 'Hide pane controls'} aria-expanded={!controlsCollapsed} aria-controls={`${id}-controls`} icon={controlsCollapsed ? <ChevronUp /> : <ChevronDown />} onClick={() => patch({collapsed:!controlsCollapsed})} />
    </HStack>
    {customizing && <PaneCustomization name={name} appearance={appearance} onChange={patch} onSave={()=>patch(appearance)} onClose={()=>setCustomizing(false)}/>}
  </VStack>
}
