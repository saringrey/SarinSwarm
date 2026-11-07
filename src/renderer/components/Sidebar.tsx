import { useEffect, useState, type DragEvent as ReactDragEvent, type ReactNode } from 'react'
import { SideNav, SideNavItem, SideNavSection, HStack, VStack, Text, StatusDot, TextInput } from '@astryxdesign/core'
import IconButton from './ui/animated-icon-button'
import { Icons } from '../lib/icons'
const { Plus, FolderOpen, Terminal, AppWindow, Settings, Trash2, Square, Palette, AudioLines } = Icons
import { agentStatus, runtimeLabel, sessions, useSessions, type AgentSession } from '../lib/sessions'
import type { Project } from '../lib/projects'
import { setPreferences, usePreferences, type Preferences } from '../lib/preferences'
import { useWorkspace } from '../lib/workspace'
import swarmIcon from '../assets/swarm-icon.png'
import SidebarTools from './SidebarTools'
import Visualizer from './Visualizer'
import { useMirroredWindows, useRun } from '../lib/automation'

export default function Sidebar({
  project,
  projects,
  opening,
  onOpenProject,
  onSetup,
  onSettings,
  onDeleteSelectedAgents,
  onReveal,
  onMoveBefore,
  addMenu
}: {
  project: Project | null
  projects: Project[]
  opening: boolean
  onOpenProject: (project: Project) => void
  onSetup: () => void
  onSettings: (section?: string) => void
  onDeleteSelectedAgents: (panelIds: string[]) => void
  onReveal: (id: string) => boolean
  onMoveBefore: (panelId: string, targetId: string) => boolean
  addMenu: ReactNode
}) {
  const agents = useSessions()
  const [selected, setSelected] = useState('')
  const [selectionMode, setSelectionMode] = useState(false)
  const [filter, setFilter] = useState('')
  const [selectedAgentIds, setSelectedAgentIds] = useState<Set<string>>(() => new Set())
  const prefs = usePreferences()
  const { notify } = useWorkspace()
  const collapsed = prefs.navigation === 'icons'
  const mirrors = useMirroredWindows()
  const run = useRun()

  function patch(value: Partial<Preferences>): void {
    try {
      setPreferences(value)
    } catch (error) {
      notify(String(error), 'error')
    }
  }

  useEffect(() => {
    if (selected && !agents.some(agent => agent.id === selected)) setSelected('')
  }, [agents, selected])

  useEffect(() => {
    const available = new Set(agents.map(agent => agent.id))
    setSelectedAgentIds(current => {
      const next = new Set([...current].filter(id => available.has(id)))
      return next.size === current.size ? current : next
    })
  }, [agents])

  function drop(target: AgentSession): void {
    if (dragging && dragging !== target.panel && onMoveBefore(dragging, target.panel)) setTimeout(() => setLayoutTick(tick => tick + 1), 60)
    setDragging(null)
  }

  function toggleSelectionMode(): void {
    if (selectionMode) {
      setSelectionMode(false)
      setSelectedAgentIds(new Set())
    } else {
      setSelectionMode(true)
      setSelectedAgentIds(new Set())
    }
  }

  function toggleAgentSelection(id: string): void {
    setSelectedAgentIds(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAllAgents(): void {
    setSelectedAgentIds(selectedAgentIds.size === agents.length ? new Set() : new Set(agents.map(agent => agent.id)))
  }

  // Matches an agent's number ("01" or "1"), runtime or name.
  const query = filter.trim().toLowerCase()
  // Listed in on-screen reading order, so dragging a row and moving its pane stay in step.
  const [layoutTick, setLayoutTick] = useState(0)
  const [dragging, setDragging] = useState<string | null>(null)
  const position = (panel: string) => document.querySelector(`[data-agent-pane="${CSS.escape(panel)}"]`)?.getBoundingClientRect()
  const ordered = [...agents].sort((a, b) => {
    const pa = position(a.panel), pb = position(b.panel)
    if (!pa || !pb) return a.number - b.number
    return Math.abs(pa.top - pb.top) > 8 ? pa.top - pb.top : pa.left - pb.left
  })
  void layoutTick
  const shown = query ? ordered.filter(agent => [String(agent.number).padStart(2, '0'), String(agent.number), runtimeLabel(agent.preset), agent.name].some(value => value.toLowerCase().includes(query))) : ordered

  function reveal(agent: AgentSession): void {
    setSelected(agent.id)
    sessions.focus(agent.id)
    if (!onReveal(agent.panel)) setSelected('')
  }

  // The few actions that matter most sit in the brand header, where they are always in reach.
  const brandActions = <>
    <IconButton data-sidebar-settings label="Settings" icon={<Settings />} variant="ghost" size="sm" onClick={() => onSettings()} />
    <IconButton label="Appearance" icon={<Palette />} variant="ghost" size="sm" onClick={() => onSettings('Appearance')} />
    <IconButton label="Open or create project" icon={<FolderOpen />} variant="ghost" size="sm" isDisabled={opening} onClick={onSetup} />
  </>

  return (
    <VStack data-sidebar-surface>
    <SideNav
      aria-label="Agents"
      style={{
        width: collapsed ? 'var(--swarm-icon-rail)' : 'var(--swarm-project-rail)',
        height: '100%',
        background: 'transparent',
        borderRight: '1px solid rgba(255, 255, 255, 0.06)'
      }}
      collapsible={{
        isCollapsed: collapsed,
        onCollapsedChange: next => patch({ navigation: next ? 'icons' : 'expanded' }),
        buttonLabel: collapsed ? 'Expand' : 'Collapse'
      }}
      topContent={<VStack gap={2} paddingBlockEnd={2}>
        {collapsed
          ? <VStack data-brand-actions gap={1} hAlign="center" paddingBlock={2}>{brandActions}</VStack>
          : <VStack data-spring-photo="brand" padding={3} gap={2} style={{ justifyContent: 'space-between' }}>
            <HStack data-brand-actions gap={1} hAlign="end">{brandActions}</HStack>
            <HStack gap={2} vAlign="center"><img src={swarmIcon} alt="" style={{width:'var(--size-spring-icon)',height:'var(--size-spring-icon)'}} /><Text data-spring-wordmark>sarinswarm.</Text></HStack>
          </VStack>}
        <VStack paddingInline={2}>{addMenu}</VStack>
        {!collapsed && agents.length > 0 && <VStack data-agent-filter paddingInline={2} gap={1}>
          <TextInput label="Filter agents" isLabelHidden size="sm" value={filter} placeholder="Filter agents…" hasClear onChange={setFilter} />
          {query && <Text type="supporting" color="secondary" role="status">{shown.length} of {agents.length} shown</Text>}
          {query && !shown.length && <Text type="supporting" color="secondary">No agents match “{filter.trim()}”.</Text>}
        </VStack>}
      </VStack>}
      footer={collapsed ? undefined : <VStack data-sidebar-actions gap={1}>
        <Text data-rail-summary type="supporting" color="secondary" role="status">{agents.filter(agent => agent.state === 'active' || agent.state === 'starting').length}/{agents.length} active · {mirrors.length} app{mirrors.length === 1 ? '' : 's'}</Text>
        {/* Stays mounted while collapsed so audio keeps playing. */}
        <VStack style={{ display: prefs.spectrumExpanded ? undefined : 'none' }}><Visualizer onCollapse={() => patch({ spectrumExpanded: false })} /></VStack>
        {!prefs.spectrumExpanded && <HStack paddingInline={2}><IconButton label="Expand Spectrum" icon={<AudioLines />} variant="ghost" size="sm" onClick={() => patch({ spectrumExpanded: true })} /></HStack>}
        <SidebarTools />
      </VStack>}
    >
      <SideNavSection title="Workspace" isHeaderHidden>
        <SideNavItem label="Projects" icon={FolderOpen} collapsible={{ defaultIsCollapsed: true }}>
          {projects.map(item => (
            <SideNavItem
              key={item.path}
              label={item.name}
              isSelected={item.path === project?.path}
              isDisabled={opening}
              onClick={() => onOpenProject(item)}
            />
          ))}
          <SideNavItem label="Open or create…" icon={Plus} isDisabled={opening} onClick={onSetup} />
        </SideNavItem>

        <SideNavItem
          label="Agents"
          icon={Terminal}
          collapsible={{ defaultIsCollapsed: prefs.collapsibleSidebar }}
          endContent={<Text type="supporting" color="secondary">{selectionMode ? `${selectedAgentIds.size}/${agents.length}` : agents.length}</Text>}
          actions={agents.length > 0 ? (
            <HStack data-agent-header-actions gap={1} vAlign="center">
              <IconButton data-agent-selection-toggle label={selectionMode ? 'Done selecting agents' : 'Select agents'} aria-pressed={selectionMode} icon={<Square />} variant={selectionMode ? 'secondary' : 'ghost'} onClick={toggleSelectionMode} />
              {selectedAgentIds.size > 0 && <IconButton data-remove-selected-agents label={`Remove ${selectedAgentIds.size} selected agent${selectedAgentIds.size === 1 ? '' : 's'}`} icon={<Trash2 />} variant="ghost" onClick={() => onDeleteSelectedAgents(agents.filter(agent => selectedAgentIds.has(agent.id)).map(agent => agent.panel))} style={{ color: 'var(--color-error)' }} />}
            </HStack>
          ) : undefined}
        >
          {shown.length ? (
            shown.map(agent => {
              const status = agentStatus(agent, run, { statusColors: prefs.statusColors })
              const StatusIcon = Icons[status.icon]
              return (
              <SideNavItem
                key={agent.id}
                label={`${String(agent.number).padStart(2, '0')} ${runtimeLabel(agent.preset)}`}
                data-agent-selection-row={agent.panel}
                data-agent-drop-target={dragging && dragging !== agent.panel ? 'true' : undefined}
                draggable={!selectionMode && !query}
                onDragStart={(event: ReactDragEvent) => { event.dataTransfer.effectAllowed = 'move'; setDragging(agent.panel) }}
                onDragOver={(event: ReactDragEvent) => { if (dragging) event.preventDefault() }}
                onDrop={(event: ReactDragEvent) => { event.preventDefault(); drop(agent) }}
                onDragEnd={() => setDragging(null)}
                isSelected={selectionMode ? selectedAgentIds.has(agent.id) : agent.id === selected}
                endContent={selectionMode
                  ? <Text type="supporting" color="secondary" aria-hidden="true">{selectedAgentIds.has(agent.id) ? '✓' : '○'}</Text>
                  : <HStack data-agent-status={status.label} gap={1} vAlign="center"><StatusDot variant={status.variant} icon={<StatusIcon />} label={status.label} /><Text type="supporting" color="secondary">{status.label}</Text></HStack>
                }
                onClick={() => selectionMode ? toggleAgentSelection(agent.id) : reveal(agent)}
              />
            )})
          ) : null}
          {selectionMode && agents.length > 0 && <SideNavItem label={selectedAgentIds.size === agents.length ? 'Clear selection' : 'Select all agents'} endContent={<Text type="supporting" color="secondary">{selectedAgentIds.size}/{agents.length}</Text>} onClick={toggleAllAgents} />}
        </SideNavItem>

        {!!mirrors.length && (
          <SideNavItem label="Apps" icon={AppWindow} collapsible={{ defaultIsCollapsed: prefs.collapsibleSidebar }} endContent={<Text type="supporting" color="secondary">{mirrors.length}</Text>}>
            {mirrors.map(mirror => (
              <SideNavItem
                key={mirror.windowId}
                label={mirror.appName}
                endContent={<StatusDot variant="success" label="Active" />}
                onClick={() => {
                  if (!onReveal(`native-${mirror.windowId}`)) {
                    window.dispatchEvent(new CustomEvent('swarm:reveal-native', { detail: mirror.windowId }))
                  }
                }}
              />
            ))}
          </SideNavItem>
        )}
      </SideNavSection>
    </SideNav>
    </VStack>
  )
}
