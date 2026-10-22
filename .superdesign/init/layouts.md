# Shared layouts
App owns window shell, toolbar, sidebar, dock, broadcast footer, setup and settings dialogs. Sidebar shows session tiles, selected session, spectrum and output. Dockview handles resizable terminal/widget panes.

### `src/renderer/App.tsx`

```tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, AudioLines, Boxes, ChevronDown, ChevronRight, FolderOpen, Image,
  Maximize2, Minus, PanelLeft, Plus, Radio, Settings as SettingsIcon, X
} from 'lucide-react'
import DockLayout, { type DockControls, type PanelKind } from './components/DockLayout'
import BroadcastDeck from './components/BroadcastDeck'
import SplashScreen from './components/SplashScreen'
import Sidebar from './components/Sidebar'
import Settings from './components/Settings'
import CameraPlate from './components/CameraPlate'
import { isRunning, runtimeRotation, useSessions } from './lib/sessions'
import { planSwarm, validLayout } from './lib/layout'
import { runtimesFor } from './lib/providers'
import { readCustomTheme, readSetting, saveSetting, themes, type CustomTheme, type ThemeId } from './lib/storage'
import { applyCustomTheme, emitThemeChange } from './lib/theme'
import { WorkspaceContext } from './lib/workspace'

const widgets: { kind: PanelKind; name: string; icon: typeof AudioLines }[] = [
  { kind: 'visualizer', name: 'Spectrum', icon: AudioLines },
  { kind: 'gif', name: 'Media deck', icon: Image },
  { kind: 'broadcast', name: 'Broadcast', icon: Radio }
]

export default function App() {
  const dock = useRef<DockControls>(null)
  const [theme, setTheme] = useState<ThemeId>(() => {
    const saved = readSetting<ThemeId>('theme', 'chrome')
    return saved === 'custom' || themes.some(item => item.id === saved) ? saved : 'chrome'
  })
  const [custom, setCustom] = useState<CustomTheme>(() => readCustomTheme())
  const [scanlines, setScanlines] = useState(() => readSetting('scanlines', false))
  const [directory, setDirectory] = useState(() => readSetting('directory', ''))
  const [settings, setSettings] = useState(false)
  const [widgetMenu, setWidgetMenu] = useState(false)
  const [rail, setRail] = useState(true)
  const [savedNames, setSavedNames] = useState<string[]>(() => readSetting('presetNames', []))
  // The opening screen asks once, and `setupSeen` is what makes it stop asking.
  // `splashOpen` is separate because the screen also runs on later launches — it
  // just opens straight on the compose step once the welcome is behind you.
  const [firstRun, setFirstRun] = useState(() => !readSetting('setupSeen', false))
  const [splashOpen, setSplashOpen] = useState(true)
  const [draftName, setDraftName] = useState('')
  const [grid, setGrid] = useState({ columns: 2, rows: 2 })
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error' } | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const agents = useSessions()
  const live = agents.filter(isRunning)
  const themeName = theme === 'custom' ? 'Custom' : themes.find(item => item.id === theme)?.name ?? 'Black Chrome'

  const notify = useCallback((message: string) => {
    setToast({ text: message, tone: /^Failed|Could not|unavailable|limit|Launch failed|Untrusted|Invalid|Could not resume|not available/.test(message) ? 'error' : 'info' })
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 6000)
  }, [])

  useEffect(() => {
    if (window.swarm) void window.swarm.app.info().then(info => setDirectory(previous => previous || info.home)).catch(error => notify(String(error)))
    return () => { if (toastTimer.current) clearTimeout(toastTimer.current) }
  }, [notify])

  /**
   * The wallpaper follows the pointer by writing two custom properties on the
   * shell, once per animation frame. This is deliberately the only place in the
   * app that reacts to raw pointer movement, and it touches no React state: a
   * light that tracks the cursor must not cost a re-render of the cockpit.
   */
  const shell = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const target = shell.current
    if (!target) return
    let queued = false
    let nextX = 0
    let nextY = 0
    const write = () => {
      queued = false
      target.style.setProperty('--mx', nextX.toFixed(3))
      target.style.setProperty('--my', nextY.toFixed(3))
    }
    const move = (event: PointerEvent) => {
      nextX = (event.clientX / window.innerWidth) * 2 - 1
      nextY = (event.clientY / window.innerHeight) * 2 - 1
      if (queued) return
      queued = true
      requestAnimationFrame(write)
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => window.removeEventListener('pointermove', move)
  }, [])

  useEffect(() => {
    if (!widgetMenu) return
    const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') setWidgetMenu(false) }
    const outside = (event: PointerEvent) => { if (!(event.target as Element).closest('.popover-anchor')) setWidgetMenu(false) }
    document.addEventListener('keydown', dismiss)
    document.addEventListener('pointerdown', outside)
    return () => { document.removeEventListener('keydown', dismiss); document.removeEventListener('pointerdown', outside) }
  }, [widgetMenu])

  // One place owns the cascade: the theme attribute, the custom overrides, and
  // the one signal the canvas and terminal renderers listen for.
  useEffect(() => {
    document.documentElement.dataset.theme = theme === 'custom' ? 'custom' : theme
    applyCustomTheme(theme === 'custom' ? custom : null)
    requestAnimationFrame(emitThemeChange)
    try { saveSetting('theme', theme); saveSetting('scanlines', scanlines); saveSetting('customTheme', custom) }
    catch (error) { notify(String(error)) }
  }, [theme, custom, scanlines, notify])

  const chooseDirectory = useCallback(async () => {
    if (!window.swarm) { notify('Workspace selection is available in the desktop app.'); return }
    try {
      const selected = await window.swarm.app.chooseDirectory()
      if (selected) { saveSetting('directory', selected); setDirectory(selected); notify('Workspace changed. Applies to new and restarted sessions.') }
    } catch (error) { notify(String(error)) }
  }, [notify])

  /** Changing the arrangement stops live sessions, so it asks first. */
  function guarded(apply: () => void): void {
    if (live.length && !window.confirm('Changing the layout stops running sessions. Continue?')) return
    apply()
  }

  function saveCurrentLayout(): void {
    const name = draftName.trim()
    if (!name || name.length > 60) { notify('Enter a layout name between 1 and 60 characters.'); return }
    dock.current?.save(name)
    const names = [...new Set([...savedNames, name])]
    try { saveSetting('presetNames', names); setSavedNames(names); setDraftName('') }
    catch (error) { notify(String(error)) }
  }

  function removeLayout(name: string): void {
    if (!window.confirm(`Delete the saved layout “${name}”?`)) return
    dock.current?.remove(name)
    const names = savedNames.filter(item => item !== name)
    try { saveSetting('presetNames', names); setSavedNames(names) } catch (error) { notify(String(error)) }
  }

  function renameLayout(from: string, to: string): void {
    const target = to.trim()
    if (!target || target === from) { setDraftName(''); return }
    dock.current?.rename(from, target)
    const names = [...new Set(savedNames.map(item => (item === from ? target : item)))]
    try { saveSetting('presetNames', names); setSavedNames(names) } catch (error) { notify(String(error)) }
  }

  /**
   * Parks the swarm the opening screen composed. The grid builder caps itself at
   * 4 × 4, so anything past sixteen is added a panel at a time; planSwarm has
   * already clamped the count to what the dock will actually accept.
   */
  function applyAgents(requested: number, briefs: string[]): void {
    const plan = planSwarm(requested)
    try { saveSetting('initialAgents', plan.count); saveSetting('setupSeen', true) } catch (error) { notify(String(error)) }
    setFirstRun(false)
    setSplashOpen(false)
    dock.current?.grid(plan.columns, plan.rows, briefs)
    for (let index = 0; index < plan.overflow; index++) dock.current?.add('terminal', index % 2 ? 'below' : 'right')
    if (plan.clamped) notify(`Agent count capped at ${plan.count}.`)
  }

  function skipSetup(): void {
    try { saveSetting('setupSeen', true) } catch (error) { notify(String(error)) }
    setFirstRun(false)
    setSplashOpen(false)
  }

  /** Reopen the composer from the sidebar. The welcome steps stay behind you. */
  function reopenSetup(): void {
    setSplashOpen(true)
  }

  // Runtimes the machine actually has, applied to every grid built from here on.
  useEffect(() => {
    if (!window.swarm) return
    void window.swarm.providers.scan()
      .then(scan => dock.current?.setRuntimes(runtimesFor(scan.agents, runtimeRotation)))
      .catch(() => undefined)
  }, [])

  const shortPath = useMemo(
    () => (directory ? directory.split(/[\\/]/).filter(Boolean).slice(-2).join(' / ') : 'Choose workspace'),
    [directory]
  )

  // The previous arrangement is kept on disk but never restored on its own.
  const canResume = useMemo(() => validLayout(readSetting<unknown>('lastLayout', null)), [])

  return (
    <WorkspaceContext.Provider value={{ directory, notify }}>
      <div className={`app-shell${scanlines ? ' scanlines' : ''}`} ref={shell}>
        <div className="wallpaper" aria-hidden="true" />
        <header className="titlebar">
          <div className="brand">
            <span className="brand-mark"><Boxes size={15} strokeWidth={1.9} /></span>
            <span className="brand-name">Sarin's Swarm</span>
          </div>
          <button className="workspace-switcher" onClick={() => void chooseDirectory()} title={directory || 'Choose a workspace'}>
            <FolderOpen size={14} />
            <span>{shortPath}</span>
            <ChevronDown size={11} />
          </button>
          <span className="spacer" />
          <CameraPlate live={live.length} parked={agents.length} bodyName={themeName} />
          {!window.swarm && <span className="env-pill"><span className="dot" />Browser preview</span>}
          {/* Settings, appearance, layouts and models all live behind this one
              control. The old arrangement offered the same panel from two places
              at once, which made the cockpit look like it had two settings
              surfaces and one of them was always buried. */}
          <div className="popover-anchor">
            <button
              className="btn quiet"
              aria-label="Settings"
              aria-haspopup="dialog"
              aria-expanded={settings}
              title="Settings, appearance, layouts and models"
              onClick={() => { setSettings(open => !open); setWidgetMenu(false) }}
            >
              <SettingsIcon size={16} />
            </button>
          </div>
          <div className="window-controls">
            <button aria-label="Minimize window" onClick={() => window.swarm?.window.minimize()}><Minus size={15} /></button>
            <button aria-label="Maximize window" onClick={() => window.swarm?.window.maximize()}><Maximize2 size={13} /></button>
            <button className="window-close" aria-label="Close window" onClick={() => window.swarm?.window.close()}><X size={16} /></button>
          </div>
        </header>

        <div className="app-body">
          {rail && (
            <Sidebar
              canResume={canResume}
              onResume={() => guarded(() => dock.current?.resume())}
              onSetup={reopenSetup}
              onAdd={() => dock.current?.add('terminal')}
              onReveal={panelId => dock.current?.reveal(panelId)}
            />
          )}

          <main className="workspace">
            <div className="toolbar">
              <button className="btn quiet" aria-label="Toggle sidebar" title="Toggle sidebar" onClick={() => setRail(open => !open)}><PanelLeft size={16} /></button>
              <button className="btn" onClick={() => dock.current?.add('terminal', 'right')}><Plus size={14} />Agent</button>
              <div className="popover-anchor">
                <button className="btn" aria-haspopup="menu" aria-expanded={widgetMenu} onClick={() => { setWidgetMenu(open => !open); setSettings(false) }}>
                  <Boxes size={14} />Widget<ChevronDown size={12} />
                </button>
                {widgetMenu && (
                  <div className="menu" role="menu">
                    {widgets.map(item => (
                      <button key={item.kind} className="menu-item" onClick={() => { dock.current?.add(item.kind); setWidgetMenu(false) }}>
                        <item.icon size={14} />{item.name}<ChevronRight className="end" size={13} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {/* Everything about how the cockpit is DIVIDED — splits, new tabs,
                  focus, grid shape and saved layouts — moved behind the cog.
                  What is left is the three things you actually reach for while
                  working. A bar of eight equal-weight icons reads as a toolbar
                  of nothing in particular; three read as an intention. */}
              <span className="spacer" />
            </div>

            <div className="dock-frame"><DockLayout ref={dock} /></div>
            <BroadcastDeck />
          </main>

          {/* Settings is scoped to the body, not the whole window. A scrim
              painted over the titlebar would swallow the one control that
              opens it, so the cog you opened settings with could not close it
              again — a toggle you cannot reach is just a dead button. The
              titlebar stays live; everything it covers does not. */}
          {settings && (
            <Settings
              theme={theme}
              custom={custom}
              scanlines={scanlines}
              savedNames={savedNames}
              draftName={draftName}
              grid={grid}
              onClose={() => setSettings(false)}
              onTheme={setTheme}
              onCustom={setCustom}
              onScanlines={setScanlines}
              onDraftName={setDraftName}
              onGrid={setGrid}
              onPreset={id => guarded(() => dock.current?.preset(id))}
              onGridApply={() => guarded(() => dock.current?.grid(grid.columns, grid.rows))}
              onSplit={side => { dock.current?.add('terminal', side); setSettings(false) }}
              onAddTab={() => { dock.current?.add('terminal', 'within'); setSettings(false) }}
              onFocus={() => { dock.current?.focus(); setSettings(false) }}
              onSave={saveCurrentLayout}
              onLoad={name => guarded(() => dock.current?.load(name))}
              onRemove={removeLayout}
              onRename={renameLayout}
            />
          )}
        </div>

        {toast && (
          <div className="toast" role="status" data-tone={toast.tone}>
            <Activity size={15} />
            <span>{toast.text}</span>
            <button className="btn quiet" aria-label="Dismiss notification" onClick={() => setToast(null)}><X size={14} /></button>
          </div>
        )}
      </div>

      {splashOpen && (
        <SplashScreen
          firstRun={firstRun}
          initialCount={readSetting('initialAgents', 2)}
          initialTasks={[]}
          onApply={applyAgents}
          onSkip={skipSetup}
        />
      )}
    </WorkspaceContext.Provider>
  )
}

```

### `src/renderer/components/Sidebar.tsx`

```tsx
import { useEffect, useMemo, useRef, useState } from 'react'
import { History, Plus, Users } from 'lucide-react'
import { isRunning, runtimeLabel, stateLabel, useSessions, type AgentSession } from '../lib/sessions'
import RailSpectrum from './RailSpectrum'

/**
 * THE SIDEBAR
 * ===========
 * One column, three things, in the order you look for them: which agents exist,
 * what the one you care about is doing, and whether anything is moving.
 *
 * WHAT THIS REPLACES, AND WHY
 * The old rail listed every agent as a two-line row — name, runtime, state — so a
 * six-agent swarm was twenty-four lines of chrome before you read a single
 * number, and nothing about it told you which panel was in front. Agents are now
 * tiles: the index and a status lamp, four to a row, which is the same shape the
 * dock is already using, so the sidebar and the workspace stop disagreeing about
 * how many agents there are. The detail of exactly one agent — the one whose
 * panel you last touched — is printed underneath, because a list where every
 * item is equally loud is a list where nothing is.
 */

const TILES = 4

function StatusLamp({ session }: { session: AgentSession }) {
  const state = isRunning(session) ? (session.state === 'idle' ? 'idle' : 'running') : session.state
  return <span className={`dot ${state}`} aria-hidden="true" />
}

export interface SidebarProps {
  /** True when a previous arrangement is on disk and can be put back. */
  canResume: boolean
  onResume: () => void
  onSetup: () => void
  onAdd: () => void
  onReveal: (panelId: string) => void
}

export default function Sidebar({ canResume, onResume, onSetup, onAdd, onReveal }: SidebarProps) {
  const agents = useSessions()
  const [picked, setPicked] = useState<string | null>(null)
  const live = agents.filter(isRunning)

  const selected = useMemo(
    () => agents.find(agent => agent.id === picked) ?? agents[0],
    [agents, picked]
  )

  const output = useOutputVolume(agents)
  const cells = Math.max(agents.length, 4)

  return (
    <aside className="rail">
      <div className="rail-head">
        <div className="rail-label">
          <span>Sessions</span>
          <span className="rail-tally">{live.length}/{agents.length}</span>
        </div>
        <div className="rail-tools">
          {canResume && (
            <button aria-label="Resume previous session" title="Put back the arrangement you had last" onClick={onResume}>
              <History size={14} />
            </button>
          )}
          <button aria-label="Agent setup" title="Compose a new swarm" onClick={onSetup}><Users size={14} /></button>
          <button aria-label="Add terminal" title="Add a terminal" onClick={onAdd}><Plus size={14} /></button>
        </div>
      </div>

      <div className="rail-scroll">
        {agents.length === 0
          ? <p className="rail-empty">No agents yet. Add one, or compose a swarm from the setup screen.</p>
          : (
            <>
              <ul className="swarm-tiles" aria-label="Agents" style={{ gridTemplateColumns: `repeat(${TILES}, 1fr)` }}>
                {agents.map(agent => (
                  <li key={agent.id}>
                    <button
                      className={`tile${selected?.id === agent.id ? ' selected' : ''}`}
                      aria-label={`${agent.name}, ${stateLabel(agent.state, agent.exitCode)}`}
                      aria-current={selected?.id === agent.id}
                      onClick={() => { setPicked(agent.id); onReveal(agent.panel) }}
                    >
                      <span className="tile-index">{String(agent.number).padStart(2, '0')}</span>
                      <StatusLamp session={agent} />
                    </button>
                  </li>
                ))}
                {Array.from({ length: cells - agents.length }, (_, index) => <li key={`pad-${index}`} className="tile-pad" aria-hidden="true" />)}
              </ul>

              {selected && (
                <section className="swarm-detail" aria-label={`${selected.name} detail`}>
                  <div className="swarm-detail-head">
                    <b>{selected.name}</b>
                    <StatusLamp session={selected} />
                    <span className="swarm-detail-state">{stateLabel(selected.state, selected.exitCode)}</span>
                  </div>
                  <p className="swarm-detail-runtime">{runtimeLabel(selected.preset)}</p>
                  {selected.task && <p className="swarm-detail-task">“{selected.task}”</p>}
                </section>
              )}
            </>
          )}

        <RailSpectrum />
        <OutputCard total={output.total} rate={output.rate} live={live.length} agents={agents.length} />
      </div>

      <div className="rail-foot">
        <span className="rail-foot-note">Sarin&rsquo;s Swarm</span>
        <span className="spacer" />
        <span className="rail-count">{live.length} live</span>
      </div>
    </aside>
  )
}

/**
 * Real output accounting, and only that.
 *
 * WHY THERE ARE NO TOKEN COUNTS
 * This app launches agents as external CLI processes. It never sees their
 * requests, their responses or their bills, so any token figure here would be a
 * guess wearing a number. Bytes returned over the PTY is something it genuinely
 * measures, so that is what it reports — and the panel says so, rather than
 * letting a missing number look like an oversight.
 */
function useOutputVolume(agents: AgentSession[]) {
  const [totals, setTotals] = useState<Record<string, number>>({})
  const rates = useRef<Record<string, number>>({})
  const counted = useRef<Record<string, number>>({})

  useEffect(() => {
    if (!window.swarm) return
    return window.swarm.pty.onData(event => {
      counted.current[event.id] = (counted.current[event.id] ?? 0) + event.data.length
      rates.current[event.id] = (rates.current[event.id] ?? 0) + event.data.length
    })
  }, [])

  // Rates are re-based on a timer, so the number shown is a real recent rate
  // rather than a whole-session average that barely moves.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setTotals(current => ({ ...current, ...rates.current }))
      rates.current = {}
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  const grand = useMemo(() => agents.reduce((sum, agent) => sum + (counted.current[agent.id] ?? 0), 0), [agents, totals])
  const rate = useMemo(() => agents.reduce((sum, agent) => sum + (totals[agent.id] ?? 0), 0), [agents, totals])
  return { total: grand, rate }
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`
  if (value < 1048576) return `${(value / 1024).toFixed(1)} kB`
  return `${(value / 1048576).toFixed(1)} MB`
}

function OutputCard({ total, rate, live, agents }: { total: number; rate: number; live: number; agents: number }) {
  return (
    <section className="rail-section rail-output">
      <div className="rail-label"><span>Output</span></div>
      <div className="output-grid">
        <span><i>total</i><b>{formatBytes(total)}</b></span>
        <span><i>now</i><b>{rate ? `${formatBytes(rate)}/s` : '—'}</b></span>
        <span><i>live</i><b>{live}/{agents}</b></span>
      </div>
    </section>
  )
}
```

### `src/renderer/components/CameraPlate.tsx`

```tsx
import { useEffect, useState } from 'react'

export interface CameraPlateProps {
  /** Sessions actually running. */
  live: number
  /** Agents parked in the cockpit. */
  parked: number
  /** The body's finish, shown as the one free-text field on the plate. */
  bodyName: string
}

/**
 * The top-plate readout — the camera chrome. On a real body the status LCD sits
 * in a milled recess between the shutter release and the film advance, and that
 * is exactly what this is: engraved labels, leading-zero counters, and a record
 * lamp that is lit only while something is genuinely running.
 *
 * Every figure is real cockpit state. There are no invented exposure values,
 * because instrumentation that lies is worse than no instrumentation at all.
 */
export default function CameraPlate({ live, parked, bodyName }: CameraPlateProps) {
  const [uptime, setUptime] = useState(0)

  useEffect(() => {
    const started = Date.now()
    const timer = setInterval(() => setUptime(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])

  const hours = Math.floor(uptime / 3600)
  const clock = hours > 0
    ? `${hours}:${String(Math.floor(uptime / 60) % 60).padStart(2, '0')}:${String(uptime % 60).padStart(2, '0')}`
    : `${String(Math.floor(uptime / 60)).padStart(2, '0')}:${String(uptime % 60).padStart(2, '0')}`

  return (
    <div className="camera-plate" role="img" aria-label={`${live} of ${parked} agents running, up ${clock}`}>
      <div className={`plate-field rec${live === 0 ? ' idle' : ''}`} title={live ? 'Recording — sessions are running' : 'Idle — no sessions running'}>
        <i className={`plate-lamp${live === 0 ? ' idle' : ''}`} aria-hidden="true" />
        <span>Rec</span>
        <b>{String(live).padStart(2, '0')}</b>
      </div>
      <div className="plate-field" title="Agents parked in the cockpit">
        <span>Panels</span>
        <b>{String(parked).padStart(2, '0')}</b>
      </div>
      <div className="plate-field plate-grid" title="Body finish">
        <span>Body</span>
        <b>{bodyName}</b>
      </div>
      <div className="plate-field" title="Time since launch">
        <span>Up</span>
        <b>{clock}</b>
      </div>
    </div>
  )
}

```

### `src/renderer/components/DockLayout.tsx`

```tsx
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { DockviewReact, themeDark, type DockviewApi, type DockviewReadyEvent, type SerializedDockview } from 'dockview-react'
import AgentTerminal, { type TerminalParams } from './AgentTerminal'
import Visualizer from './Visualizer'
import GifDeck from './GifDeck'
import BroadcastDeck from './BroadcastDeck'
import PaneTab, { type PaneTabParams, type PanelKind } from './PaneTab'
import GravityStars from './ui/gravity-stars'
import { readSetting, saveSetting } from '../lib/storage'
import { validLayout } from '../lib/layout'
import { useWorkspace } from '../lib/workspace'
import { runtimeRotation, type AgentPreset } from '../lib/sessions'

export type { PanelKind } from './PaneTab'
export type LayoutPreset = 'matrix' | 'focus' | 'dual' | 'solo' | 'wide'
export interface DockControls {
  add(kind: PanelKind, direction?: 'right' | 'below' | 'within'): void
  preset(name: LayoutPreset): void
  grid(columns: number, rows: number, briefs?: string[]): void
  save(name: string): void
  load(name: string): void
  remove(name: string): void
  rename(from: string, to: string): void
  focus(): void
  reveal(panelId: string): void
  resume(): void
  /** Runtimes the machine actually has, applied to grids built from now on. */
  setRuntimes(runtimes: AgentPreset[]): void
}
const components = {
  terminal: AgentTerminal,
  visualizer: Visualizer,
  gif: GifDeck,
  broadcast: () => <BroadcastDeck />
}
/** Stable identity: dockview rebuilds its whole API when this object changes. */
const tabComponents = { pane: PaneTab }
const widgetTitles: Record<Exclude<PanelKind, 'terminal'>, string> = { visualizer: 'Spectrum', gif: 'Media deck', broadcast: 'Broadcast' }
const widgets: { kind: PanelKind; label: string }[] = [
  { kind: 'visualizer', label: 'Spectrum' },
  { kind: 'gif', label: 'Media deck' },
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
  const widgets = new Set<PanelKind>(['visualizer', 'gif', 'broadcast'])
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

function buildPreset(api: DockviewApi, preset: LayoutPreset): void {
  api.clear()
  const terminal = (id: string, number: number, runtime: AgentPreset, position?: { referencePanel: string; direction: 'right' | 'below' }) =>
    api.addPanel<DockParams>({ id, component: 'terminal', tabComponent: 'pane', title: `Agent ${number}`, params: { preset: runtime, number, ...tabParams('terminal', number) }, renderer: 'always', position })
  const widget = (id: string, kind: Exclude<PanelKind, 'terminal'>, position?: { referencePanel?: string; direction: 'right' | 'below' }) =>
    api.addPanel<DockParams>({ id, component: kind, tabComponent: 'pane', title: widgetTitles[kind], params: tabParams(kind), renderer: 'always', position })

  terminal('agent-1', 1, 'claude')
  if (preset === 'wide' || preset === 'matrix' || preset === 'dual') terminal('agent-2', 2, 'codex', { referencePanel: 'agent-1', direction: 'right' })
  if (preset === 'matrix') {
    terminal('agent-3', 3, 'aider', { referencePanel: 'agent-1', direction: 'below' })
    terminal('agent-4', 4, 'zsh', { referencePanel: 'agent-2', direction: 'below' })
  }
  if (preset !== 'wide') {
    widget('spectrum', 'visualizer', { direction: 'right' })
    widget('vibe', 'gif', { referencePanel: 'spectrum', direction: 'below' })
  }
  if (preset !== 'solo') {
    api.getPanel('spectrum')?.group.api.setSize({ width: 300 })
    api.getPanel('agent-1')?.api.setActive()
  }
}

/**
 * Even rows and columns of agents, for people who want the swarm to fill the
 * window. `briefs` comes straight off the opening screen: each agent is given
 * the brief for its own index, so the swarm arrives already pointed at work
 * rather than sixteen blank shells.
 */
function buildGrid(api: DockviewApi, columns: number, rows: number, briefs: string[] = [], runtimes: AgentPreset[] = runtimeRotation): void {
  api.clear()
  const total = columns * rows
  for (let index = 0; index < total; index++) {
    const number = index + 1
    const task = (briefs[index] ?? '').trim()
    api.addPanel<DockParams>({
      id: `agent-${number}`,
      component: 'terminal',
      tabComponent: 'pane',
      title: `Agent ${number}`,
      params: { preset: runtimes[index % runtimes.length], number, ...(task ? { task } : {}), ...tabParams('terminal', number) },
      renderer: 'always',
      position: index === 0 ? undefined : { referencePanel: `agent-${number - 1}`, direction: number % columns === 0 ? 'right' : 'below' }
    })
  }
  api.getPanel('agent-1')?.api.setActive()
}

export default forwardRef<DockControls>(function DockLayout(_props, ref) {
  const dock = useRef<DockviewApi | null>(null)
  const subscription = useRef<{ dispose(): void } | undefined>(undefined)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const sequence = useRef(5)
  /** Runtimes discovered on this machine, so a new swarm starts with real CLIs. */
  const activeRuntimes = useRef<AgentPreset[]>(runtimeRotation)
  const { notify } = useWorkspace()
  /**
   * Keeps a copy of what you were last doing so the sidebar can offer to put it
   * back. This is deliberately NOT a restore: a cockpit that silently rebuilds
   * yesterday's arrangement every morning is a cockpit you cannot trust, and it
   * is why there is a Resume control rather than an invisible one.
   */
  function persist(): void {
    if (!dock.current) return
    try { saveSetting('lastLayout', dock.current.toJSON()) }
    catch (error) { notify(`Layout save failed: ${String(error)}`) }
  }
  function replaceSequence(next: number): void { sequence.current = next }
  useEffect(() => {
    window.addEventListener('beforeunload', persist)
    return () => { window.removeEventListener('beforeunload', persist); if (saveTimer.current) clearTimeout(saveTimer.current); subscription.current?.dispose() }
  }, [notify])
  useImperativeHandle(ref, () => ({
    setRuntimes(next) { activeRuntimes.current = next.length ? next : runtimeRotation },
    add(kind, direction = 'right') {
      const api = dock.current
      if (!api) return
      if (api.panels.length >= 40 || (kind === 'terminal' && api.panels.filter(panel => panel.view.contentComponent === 'terminal').length >= 24)) { notify('Workspace panel limit reached.'); return }
      const number = sequence.current++
      api.addPanel<DockParams>({ id: `${kind}-${crypto.randomUUID()}`, component: kind, tabComponent: 'pane', title: panelName(kind, kind === 'terminal' ? number : undefined), params: { preset: 'zsh', number, ...tabParams(kind, kind === 'terminal' ? number : undefined) }, renderer: 'always', position: api.activePanel ? { referencePanel: api.activePanel.id, direction } : undefined })
    },
    preset(name) { if (dock.current) { buildPreset(dock.current, name); replaceSequence(5) } },
    grid(columns, rows, briefs = []) {
      if (!dock.current) return
      const safeColumns = Math.min(4, Math.max(1, Math.round(columns)))
      const safeRows = Math.min(4, Math.max(1, Math.round(rows)))
      if (safeColumns * safeRows > 16) { notify('Grids are limited to 16 agents.'); return }
      buildGrid(dock.current, safeColumns, safeRows, briefs, activeRuntimes.current)
      replaceSequence(safeColumns * safeRows + 1)
      notify(`Grid set to ${safeColumns} × ${safeRows}.`)
    },
    resume() {
      const stored = readSetting<unknown>('lastLayout', null)
      if (!validLayout(stored)) { notify('There is no earlier session to resume.'); return }
      try { dock.current?.fromJSON(normalizeLayout(stored)); updateSequence(); notify('Resumed the previous session.') }
      catch (error) { notify(`Could not resume: ${String(error)}`) }
    },
    save(name) {
      if (!dock.current) return
      try { saveSetting(`preset.${name}`, dock.current.toJSON()); notify(`Saved layout: ${name}`) } catch (error) { notify(`Layout save failed: ${String(error)}`) }
    },
    load(name) {
      const layout = readSetting<unknown>(`preset.${name}`, null)
      if (!validLayout(layout)) { notify('This saved layout is missing or invalid.'); return }
      try { dock.current?.fromJSON(normalizeLayout(layout)); updateSequence(); notify(`Loaded layout: ${name}`) }
      catch (error) { notify(`Could not restore layout: ${String(error)}`); if (dock.current && !dock.current.panels.length) buildPreset(dock.current, 'matrix') }
    },
    remove(name) {
      try {
        localStorage.removeItem(`swarm.v1.preset.${name}`)
        notify(`Deleted layout: ${name}`)
      } catch (error) { notify(String(error)) }
    },
    rename(from, to) {
      const target = to.trim()
      if (!target || target.length > 60) { notify('Enter a layout name between 1 and 60 characters.'); return }
      if (from === target) return
      const layout = readSetting<unknown>(`preset.${from}`, null)
      if (!validLayout(layout)) { notify('That saved layout is missing or invalid.'); return }
      try {
        saveSetting(`preset.${target}`, layout)
        localStorage.removeItem(`swarm.v1.preset.${from}`)
        notify(`Renamed layout to ${target}.`)
      } catch (error) { notify(String(error)) }
    },
    focus() {
      const api = dock.current?.activePanel?.api
      if (!api) return
      api.isMaximized() ? api.exitMaximized() : api.maximize()
    },
    reveal(panelId) { dock.current?.getPanel(panelId)?.api.setActive() }
  }))
  function updateSequence(): void {
    sequence.current = Math.max(5, ...(dock.current?.panels.map(panel => Number(panel.params?.number || 0) + 1) || []))
  }
  function ready(event: DockviewReadyEvent): void {
    dock.current = event.api
    // No restore here, ever. The previous arrangement is still on disk and the
    // sidebar offers it back; putting it back silently is what this used to do
    // and it is why a launch could feel like someone else set it up.
    buildPreset(event.api, 'matrix')
    subscription.current = event.api.onDidLayoutChange(() => {
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(persist, 400)
    })
  }
  return <DockviewReact className="swarm-dock" theme={themeDark} components={components} tabComponents={tabComponents} onReady={ready} disableFloatingGroups={false} watermarkComponent={() => (
    <GravityStars className="h-full w-full" color="var(--star)" connectDistance={110} count={150} glow={6} tint={0.5} twinkle={0.4} gravity={0.4}>
      <div className="empty-workspace"><strong>Nothing docked</strong><small>Add an agent or a widget from the toolbar.</small></div>
    </GravityStars>
  )} />
})

export { widgets }

```

### `src/renderer/components/PaneTab.tsx`

```tsx
import type { IDockviewPanelHeaderProps } from 'dockview-react'
import { AudioLines, Image, Radio } from 'lucide-react'

export type PanelKind = 'terminal' | 'visualizer' | 'gif' | 'broadcast'

export interface PaneTabParams {
  kind: PanelKind
  /** Agent index. Widgets have none, and show a glyph instead. */
  number?: number
}

const glyphs = { visualizer: AudioLines, gif: Image, broadcast: Radio } as const

/**
 * Dock tabs carry no title. A lone pane is identified by what is inside it, and
 * only when two panes share a group does the strip need to say which is which —
 * so an agent is just its number and a widget is just its glyph.
 *
 * The tab is a label and a drag handle, nothing else: closing lives in each
 * pane's own header, which is both a bigger target and the only place it is
 * needed, so the two never duplicate each other's accessible name.
 */
export default function PaneTab({ params }: IDockviewPanelHeaderProps<PaneTabParams>) {
  const Glyph = params.kind === 'terminal' ? undefined : glyphs[params.kind]
  return (
    <span className="pane-tab-mark" aria-hidden="true">
      {Glyph ? <Glyph size={13} strokeWidth={2} /> : <span className="pane-tab-index">{params.number ?? 1}</span>}
    </span>
  )
}

```

### `src/renderer/components/BroadcastDeck.tsx`

```tsx
import { useState } from 'react'
import { CornerDownLeft, Radio, Send } from 'lucide-react'
import { isRunning, runtimeLabel, sessions, stateLabel, useSessions } from '../lib/sessions'
import { useWorkspace } from '../lib/workspace'

const UNSAFE = /[\r\n\x00-\x08\x0b-\x1f\x7f]/

export default function BroadcastDeck() {
  const live = useSessions().filter(isRunning)
  const [every, setEvery] = useState(false)
  const [submit, setSubmit] = useState(false)
  const [target, setTarget] = useState('focused')
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const { notify } = useWorkspace()

  async function send(): Promise<void> {
    if (busy) return
    const text = prompt.trim()
    if (!text) return
    if (!window.swarm || !live.length) { notify('Start a session before sending a prompt.'); return }
    if (text.length > 32000 || UNSAFE.test(text)) { notify('Prompts must be a single line without terminal control characters.'); return }
    const targetId = target === 'focused' ? sessions.focused() ?? live[0].id : target
    const recipients = every ? live : live.filter(item => item.id === targetId)
    setBusy(true)
    const results = await Promise.allSettled(recipients.map(item => window.swarm!.pty.write({ id: item.id, data: submit ? `${text}\r` : text })))
    setBusy(false)
    const delivered = results.filter(result => result.status === 'fulfilled').length
    notify(`${submit ? 'Sent' : 'Pasted'} to ${delivered} of ${recipients.length} session${recipients.length === 1 ? '' : 's'}${delivered < recipients.length ? ' · one became unavailable' : ''}.`)
    if (delivered === recipients.length) setPrompt('')
  }

  return (
    <section className="command-bar" aria-label="Swarm broadcast">
      <div className="command-status">
        <Radio size={14} />
        <span><b>{live.length}</b> <span className="hide-sm">of {useSessions().length} running</span></span>
      </div>

      <button
        className={`toggle${every ? ' on' : ''}`}
        aria-pressed={every}
        onClick={() => setEvery(value => !value)}
        title="Send to every running session instead of one"
      >
        {every ? 'Broadcast' : 'Targeted'} <span className="count">({live.length})</span>
      </button>

      <form className="command-field" onSubmit={event => { event.preventDefault(); void send() }}>
        <input
          aria-label="Broadcast prompt"
          value={prompt}
          maxLength={32000}
          onChange={event => setPrompt(event.target.value)}
          placeholder={every ? 'Send one prompt to every running session' : `Send a prompt to ${target === 'focused' ? (live[0] ? runtimeLabel(live[0].preset) : 'the focused session') : (live.find(item => item.id === target) ? runtimeLabel(live.find(item => item.id === target)!.preset) : 'a session')}`}
        />
        {!every && (
          <select className="select" aria-label="Target session" value={target} onChange={event => setTarget(event.target.value)}>
            <option value="focused">Focused</option>
            {live.map(item => <option key={item.id} value={item.id}>{item.name} · {stateLabel(item.state, item.exitCode)}</option>)}
          </select>
        )}
        <button className={`toggle${submit ? ' on' : ''}`} aria-pressed={submit} onClick={() => setSubmit(value => !value)} title="Send Enter after the prompt">
          {submit ? <CornerDownLeft size={12} /> : null} Submit
        </button>
        <button className="btn accent" type="submit" disabled={busy || !prompt.trim()}>
          {submit ? <Send size={14} /> : null}{submit ? 'Send' : 'Paste'}
        </button>
      </form>
    </section>
  )
}
```
