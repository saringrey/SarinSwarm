import { useEffect, useRef, useState } from 'react'
import {
  AppShell,
  StackItem,
  Selector,
  Text,
  HStack,
  VStack,
  TextInput
} from '@astryxdesign/core'
import Button from './ui/code-button'
import { Icons } from '../lib/icons'
const { X, ArrowRight, FolderOpen, RotateCcw, TerminalSquare, SlidersHorizontal, Moon, Sun } = Icons
import IconButton from './ui/animated-icon-button'
import { runtimesFor, useProviderScan } from '../lib/providers'
import { usePreferences, setPreferences } from '../lib/preferences'
import { presets, runtimeRotation, type AgentPreset } from '../lib/sessions'
import { projectName, validAgents, type AgentConfig, type Project, type ProjectState, type PaneArrangement } from '../lib/projects'
import { readSetting, saveSetting } from '../lib/storage'
import { normalizePane, paneDefaults, type PaneAppearance } from '../lib/pane-appearance'
import SplashLandscape from './SplashLandscape'
import SplashShader from './SplashShader'
import { isReactiveShader } from '../lib/live-shaders'
import SplashWordmark from './SplashWordmark'
import Segments from './Segments'
import SplashDetected from './SplashDetected'
import SplashAgentSetup from './SplashAgentSetup'
import SplashPermissions from './SplashPermissions'
import SplashTemplates from './SplashTemplates'
import { deleteTemplate, readTemplates, saveTemplate, type SwarmTemplate } from '../lib/templates'
import { BorderBeam } from '@/components/ui/border-beam'


const SWARM_PRESETS = [
  { count: 1, label: '1 agent' },
  { count: 2, label: '2 agents' },
  { count: 4, label: '4 agents' },
  { count: 8, label: '8 agents' }
]

export default function SplashScreen({
  projects,
  onApply,
  onSkip
}: {
  projects: ProjectState
  onApply: (project: Project) => Promise<void>
  onSkip: () => void
}) {
  const prefs = usePreferences()
  const providerScan = useProviderScan()
  const { scan } = providerScan
  const [path, setPath] = useState(projects.current?.path ?? '')
  const [mode, setMode] = useState<'open' | 'create'>('open')
  const [name, setName] = useState('')
  const [count, setCount] = useState(Math.max(1, projects.current?.agents.length ?? prefs.defaultCount))
  const [arrangement, setArrangement] = useState<PaneArrangement>(projects.current?.arrangement ?? prefs.paneArrangement)
  const [harness, setHarness] = useState<AgentPreset>(projects.current?.agents[0]?.preset ?? prefs.defaultHarness)
  const [command, setCommand] = useState(prefs.defaultCommand)
  const [appearance, setAppearance] = useState<PaneAppearance>(() => normalizePane(readSetting('launchAppearance', projects.current?.agents[0]?.appearance ?? paneDefaults)))
  const [agents, setAgents] = useState<AgentConfig[]>(() => Array.from({ length: 24 }, (_, i) => {
    const existing = projects.current?.agents[i]
    const base = existing ?? { preset: prefs.defaultHarness, custom: prefs.defaultCommand, task: '' }
    return { ...base, appearance: normalizePane(base.appearance ?? appearance) }
  }))
  const [problem, setProblem] = useState('')
  const [templates, setTemplates] = useState(readTemplates)
  const [busy, setBusy] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const picked = useRef(false)

  // Every press in the launcher pops: a ripple blooms from the pointer and a few
  // light-green sparks burst out of the button.
  useEffect(() => {
    if (prefs.reducedMotion || prefs.animationSpeed === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const press = (event: PointerEvent) => {
      const button = (event.target as Element | null)?.closest<HTMLElement>('[data-launch-screen] [data-setup-surface] button')
      if (!button || button.matches(':disabled, [aria-disabled="true"]')) return
      const bounds = button.getBoundingClientRect()
      const ripple = document.createElement('span')
      ripple.dataset.splashRipple = ''
      ripple.style.left = `${event.clientX - bounds.left}px`
      ripple.style.top = `${event.clientY - bounds.top}px`
      ripple.style.setProperty('--ripple-size', `${Math.max(bounds.width, bounds.height) * 2.2}px`)
      button.append(ripple)
      ripple.addEventListener('animationend', () => ripple.remove(), { once: true })
      const burst = document.createElement('span')
      burst.dataset.splashBurst = ''
      burst.style.left = `${event.clientX}px`
      burst.style.top = `${event.clientY}px`
      for (let index = 0; index < 7; index++) {
        const spark = document.createElement('i')
        const angle = (index / 7) * Math.PI * 2 + Math.random() * .6
        const reach = 18 + Math.random() * 16
        spark.style.setProperty('--spark-x', `${Math.cos(angle) * reach}px`)
        spark.style.setProperty('--spark-y', `${Math.sin(angle) * reach}px`)
        burst.append(spark)
      }
      document.body.append(burst)
      setTimeout(() => burst.remove(), 700)
    }
    document.addEventListener('pointerdown', press)
    return () => document.removeEventListener('pointerdown', press)
  }, [prefs.reducedMotion, prefs.animationSpeed])

  const harnessChoices = presets.map(preset => ({
    value: preset.id,
    label: preset.label
  }))

  useEffect(() => {
    if (!scan || picked.current || projects.current) return
    const first = runtimesFor(scan.agents, runtimeRotation)[0]
    setHarness(first)
    setAgents(prev => prev.map(agent => ({ ...agent, preset: first })))
  }, [scan, projects.current])

  function chooseHarness(value: AgentPreset) {
    picked.current = true
    setHarness(value)
    setAgents(prev => prev.map(agent => ({ ...agent, app: undefined, preset: value, custom: value === 'custom' ? command : agent.custom })))
  }

  function updateAgent(index: number, patch: Partial<AgentConfig>): void {
    setAgents(previous => previous.map((agent, i) => i === index ? { ...agent, ...patch } : agent))
  }

  function updateAppearance(patch: Partial<PaneAppearance>): void {
    const next = normalizePane({ ...appearance, ...patch })
    setAppearance(next)
    setAgents(previous => previous.map(agent => ({ ...agent, appearance: next })))
    try { saveSetting('launchAppearance', next) } catch (error) { setProblem(String(error)) }
  }

  function applyTemplate(template: SwarmTemplate): void {
    setCount(template.agents.length)
    setArrangement(template.arrangement)
    setAppearance(template.appearance)
    setAgents(previous => [...template.agents, ...previous.slice(template.agents.length)].slice(0, 24))
    setProblem('')
  }

  function saveCurrentTemplate(templateName: string): void {
    try { setTemplates(saveTemplate({ name: templateName, agents: agents.slice(0, count), arrangement, appearance })) }
    catch (error) { setProblem(String(error).replace(/^Error: /, '')) }
  }

  async function browseFolder(): Promise<void> {
    if (!window.swarm) {
      setProblem('Open in the desktop app to select folders.')
      return
    }
    try {
      const selected = await window.swarm.app.chooseDirectory()
      if (selected) {
        setPath(selected)
        setProblem('')
      }
    } catch (error) {
      setProblem(String(error))
    }
  }

  async function launch(): Promise<void> {
    setProblem('')
    const selectedAgents = agents.slice(0, count).map(agent => ({ ...agent, appearance: normalizePane(agent.appearance ?? appearance) }))
    if (!validAgents(selectedAgents)) {
      setProblem('Please provide valid agent configurations.')
      return
    }
    if (!path.trim()) {
      setProblem('Select a project directory to launch.')
      return
    }
    if (mode === 'create' && !name.trim()) {
      setProblem('Enter a name for the new project folder.')
      return
    }
    if (!window.swarm) {
      setProblem('Desktop bridge required.')
      return
    }

    setBusy(true)
    try {
      const resolved = mode === 'create'
        ? await window.swarm.app.createProject({ parent: path, name })
        : await window.swarm.app.openProject(path)
      setPath(resolved)
      await onApply({
        name: projectName(resolved),
        path: resolved,
        agents: selectedAgents,
        arrangement,
        updatedAt: Date.now()
      })
    } catch (error) {
      setProblem(String(error))
    } finally {
      setBusy(false)
    }
  }

  const recent = projects.recent[0]

  return (
    <AppShell
      data-launch-screen
      data-splash-night={prefs.splashNightMode ? 'true' : undefined}
      role="dialog"
      aria-modal="true"
      aria-label="Launch Workspace"
      tabIndex={-1}
      height="fill"
      contentPadding={0}
      mobileNav={{ breakpoint: 'none' }}
      variant="surface"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100dvh',
        maxWidth: 'none',
        margin: 0,
        padding: 0,
        overflow: 'hidden',
        background: prefs.splashNightMode ? 'transparent' : 'var(--color-background-body)',
        display: 'flex',
        alignItems: 'stretch',
        justifyContent: 'stretch',
        zIndex: 120
      }}
    >
      {!prefs.splashNightMode && <SplashLandscape />}
      {!prefs.splashNightMode && isReactiveShader(prefs.shaderStyle) && <SplashShader />}
      <VStack data-splash-frame height="100%" width="100%" style={{ minWidth: 0, minHeight: 0, position: 'relative', zIndex: 1 }}>
        <HStack data-window-drag data-splash-header height="var(--size-splash-header)" hAlign="end" vAlign="center" style={{ flexShrink: 0 }}>
          <HStack gap={2} vAlign="center">
            <IconButton data-splash-night-switch label="Night mode" aria-pressed={prefs.splashNightMode} icon={prefs.splashNightMode ? <Sun /> : <Moon />} variant="ghost" onClick={() => setPreferences({ splashNightMode: !prefs.splashNightMode })} />
            <IconButton label="Quit SarinSwarm" icon={<X />} variant="ghost" isDisabled={busy} onClick={() => window.swarm?.window.quit()} />
          </HStack>
        </HStack>

        <StackItem data-splash-main size="fill">
          <SplashWordmark echo />
          <SplashWordmark />
          <div data-splash-stage>
            <BorderBeam className="splash-beam" size="md" colorVariant="forest" theme="dark" active={prefs.splashRim && !prefs.reducedMotion && prefs.animationSpeed > 0} strength={prefs.splashRim ? 1 : 0} brightness={1.6} duration={2.6 / Math.max(prefs.animationSpeed, 0.1)} borderRadius={prefs.panelRadius}>
              <VStack
                data-setup-surface
                data-splash-motion={prefs.reducedMotion || prefs.animationSpeed === 0 ? 'still' : 'full'}
                  width="100%"
                gap={2}
                style={{
                  minWidth: 0,
                  minHeight: 0,
                  maxHeight: '100%',
                  overflowY: 'auto',
                  backgroundColor: 'var(--color-splash-panel)',
                  backgroundImage: 'var(--gradient-splash-panel)',
                  border: 'var(--border-width) solid var(--color-splash-border)',
                  borderRadius: 'var(--radius-splash-panel)',
                  boxShadow: 'var(--shadow-splash-glass)'
                }}
              >
                {recent && !path && mode === 'open' && (
                  <HStack data-splash-recent gap={2} vAlign="center">
                    <RotateCcw aria-hidden="true" />
                    <Text weight="medium" maxLines={1} style={{ flex: 1, minWidth: 0 }}>{recent.name} <Text as="span" type="supporting" color="secondary">· {recent.agents.length} agent{recent.agents.length === 1 ? '' : 's'}</Text></Text>
                    <Button
                      label="Resume"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setPath(recent.path)
                        setCount(recent.agents.length)
                        setArrangement(recent.arrangement ?? prefs.paneArrangement)
                      }}
                    />
                  </HStack>
                )}

                <HStack data-splash-title vAlign="end" gap={2}>
                  <Text data-splash-heading>new swarm</Text>
                  <StackItem size="fill" />
                  <Text data-splash-step aria-hidden="true">{count} × {harnessChoices.find(choice => 'value' in choice && choice.value === harness)?.label ?? harness}</Text>
                </HStack>

                <VStack data-splash-field gap={1}>
                  <Text data-splash-label>PROJECT</Text>
                  <HStack data-splash-row gap={1.5} vAlign="center">
                    <TextInput
                      id="splash-project-path"
                      label="Project directory"
                      isLabelHidden
                      value={path}
                      onChange={setPath}
                      placeholder={mode === 'create' ? 'Parent folder…' : 'Project folder…'}
                      width="100%"
                    />
                    <IconButton label="Browse" icon={<FolderOpen />} variant="ghost" onClick={() => void browseFolder()} />
                  </HStack>
                </VStack>

                {mode === 'create' && (
                  <TextInput
                    label="New project name"
                    isLabelHidden
                    value={name}
                    onChange={setName}
                    placeholder="New project name"
                  />
                )}

                <HStack data-splash-pair gap={3} vAlign="start">
                  <VStack data-splash-field gap={1}>
                    <Text data-splash-label>AGENTS</Text>
                    <div data-splash-count>
                      <Segments
                        label="Agent count"
                        options={SWARM_PRESETS.map(preset => ({ value: preset.count, label: String(preset.count), name: preset.label }))}
                        value={count}
                        onChange={setCount}
                      />
                    </div>
                  </VStack>
                  <VStack data-splash-field gap={1} style={{ flex: 1, minWidth: 0 }}>
                    <Text data-splash-label>HARNESS</Text>
                    <Selector
                      label="Primary Agent Runtime"
                      isLabelHidden
                      startIcon={<TerminalSquare />}
                      value={harness}
                      options={harnessChoices}
                      onChange={val => chooseHarness(val as AgentPreset)}
                    />
                  </VStack>
                </HStack>

                <SplashPermissions />

                {showAdvanced && (
                  <VStack id="splash-agent-setup" data-splash-advanced gap={2}>
                    <Text data-splash-label>EACH AGENT</Text>
                    <SplashAgentSetup
                      id="splash-agent-options"
                      agents={agents}
                      count={count}
                      harness={harness}
                      command={command}
                      choices={harnessChoices}
                      appearance={appearance}
                      onAgent={updateAgent}
                      onCommand={val => {
                        setCommand(val)
                        setPreferences({ defaultCommand: val })
                        setAgents(prev => prev.map(a => (a.preset === 'custom' ? { ...a, custom: val } : a)))
                      }}
                      onLook={updateAppearance}
                      onIsolated={isolated => setAgents(prev => prev.map(agent => ({ ...agent, isolated })))}
                    />
                    <HStack data-splash-row gap={2} vAlign="center">
                      <Text data-splash-label>SOURCE</Text>
                      <Segments
                        label="Project source"
                        options={[{ value: 'open', label: 'Existing' }, { value: 'create', label: 'New' }]}
                        value={mode}
                        onChange={next => {
                          setMode(next)
                          if (next === 'create') setPath('')
                        }}
                      />
                    </HStack>
                    <SplashTemplates templates={templates} onApply={applyTemplate} onDelete={templateName => setTemplates(deleteTemplate(templateName))} onSave={saveCurrentTemplate} />
                    <SplashDetected state={providerScan} busy={providerScan.busy} rescan={providerScan.rescan} runtime={harness} onRuntime={chooseHarness} />
                  </VStack>
                )}

                {problem && <Text role="alert" data-splash-problem>{problem}</Text>}

                <HStack data-splash-footer vAlign="center" gap={2}>
                  <Button
                    data-splash-customize
                    label="Advanced"
                    icon={<SlidersHorizontal />}
                    variant="ghost"
                    size="sm"
                    aria-expanded={showAdvanced}
                    aria-controls="splash-agent-setup"
                    aria-pressed={showAdvanced}
                    onClick={() => setShowAdvanced(value => !value)}
                  />
                  <StackItem size="fill" />
                  <Button label="Skip" variant="ghost" size="sm" isDisabled={busy} onClick={onSkip} />
                  <Button label="Start" variant="primary" size="sm" icon={<ArrowRight />} isLoading={busy} onClick={() => void launch()} />
                </HStack>
              </VStack>
            </BorderBeam>
          </div>
        </StackItem>
      </VStack>
    </AppShell>
  )
}
