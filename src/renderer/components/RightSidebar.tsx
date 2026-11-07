import { useState } from 'react'
import { HStack, StackItem, Text, VStack } from '@astryxdesign/core'
import IconButton from './ui/animated-icon-button'
import Button from './ui/code-button'
import { Icons } from '../lib/icons'
import Segments from './Segments'
import UsagePanel from './UsagePanel'
import SidebarTools from './SidebarTools'
import Visualizer from './Visualizer'
import { ToolSection, toolSections, type WorkspaceToolsSection } from './WorkspaceTools'
import { setPreferences, usePreferences } from '../lib/preferences'
const { PanelRight, Gauge, ChevronDown, ChevronRight, Plus, AudioLines, BarChart3 } = Icons

export type RightPanel = 'Usage' | 'Tools'
export interface QuickAction { label: string; group: string; onSelect(): void; destructive?: boolean }

const toolNames: Record<WorkspaceToolsSection, string> = { Resources: 'Resources', Stats: 'Run stats', Recovery: 'Interrupted runs', Changes: 'Change review', Connections: 'Connections' }

export default function RightSidebar({ open, onOpenChange, panel, onPanel, section, onSection, onSettings, actions }: {
  open: boolean
  onOpenChange(open: boolean): void
  panel: RightPanel
  onPanel(panel: RightPanel): void
  section: WorkspaceToolsSection | null
  onSection(section: WorkspaceToolsSection | null): void
  onSettings(section: string): void
  actions: QuickAction[]
}) {
  const prefs = usePreferences()
  const [actionsOpen, setActionsOpen] = useState(true)
  const groups = [...new Set(actions.map(action => action.group))]
  const show = (next: RightPanel) => { onPanel(next); onOpenChange(true) }
  return <VStack as="aside" data-right-sidebar data-open={open} aria-label="Usage and workspace tools" height="100%">
    {!open && <VStack data-right-rail gap={1} hAlign="center" paddingBlock={2}>
      <IconButton label="Expand sidebar" tooltip="Show usage and tools" icon={<PanelRight />} variant="ghost" size="sm" onClick={() => onOpenChange(true)} />
      <IconButton label="Usage" tooltip="Token usage" icon={<BarChart3 />} variant="ghost" size="sm" onClick={() => show('Usage')} />
      <IconButton label="Workspace tools" tooltip="Workspace tools" icon={<Gauge />} variant="ghost" size="sm" onClick={() => show('Tools')} />
    </VStack>}
    {/* Stays mounted while collapsed so the spectrum keeps playing. */}
    <VStack data-right-body hidden={!open} style={{ display: open ? 'flex' : 'none' }} height="100%">
      <HStack data-right-head gap={2} vAlign="center" paddingInline={3} paddingBlock={2}>
        <StackItem size="fill"><Segments label="Sidebar panel" options={[{ value: 'Usage' as RightPanel, label: 'Usage' }, { value: 'Tools' as RightPanel, label: 'Tools' }]} value={panel} onChange={onPanel} /></StackItem>
        <IconButton label="Collapse sidebar" icon={<PanelRight />} variant="ghost" size="sm" onClick={() => onOpenChange(false)} />
      </HStack>
      <VStack data-right-scroll gap={3} padding={3} style={{ overflowY: 'auto', minHeight: 0, flex: 1 }}>
        <VStack hidden={panel !== 'Usage'} style={{ display: panel === 'Usage' ? undefined : 'none' }}><UsagePanel active={open && panel === 'Usage'} /></VStack>
        <VStack gap={2} hidden={panel !== 'Tools'} style={{ display: panel === 'Tools' ? undefined : 'none' }}>
          <VStack data-right-section gap={2}>
            <button type="button" data-right-trigger aria-expanded={actionsOpen} onClick={() => setActionsOpen(value => !value)}>{actionsOpen ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}<Text weight="medium">Add to workspace</Text></button>
            {actionsOpen && <VStack gap={2}>{groups.map(group => <VStack key={group} gap={1}>
              <Text data-stat-label>{group.toUpperCase()}</Text>
              <HStack gap={1} wrap="wrap">{actions.filter(action => action.group === group).map(action => <Button key={action.label} label={action.label} size="sm" variant="ghost" icon={group === 'Agents' ? <Plus /> : undefined} style={action.destructive ? { color: 'var(--color-error)' } : undefined} onClick={action.onSelect} />)}</HStack>
            </VStack>)}</VStack>}
          </VStack>
          {toolSections.map(name => <VStack key={name} data-right-section gap={2}>
            <button type="button" data-right-trigger aria-expanded={section === name} onClick={() => onSection(section === name ? null : name)}>{section === name ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}<Text weight="medium">{toolNames[name]}</Text></button>
            {section === name && <VStack data-right-tool padding={1}><ToolSection section={name} onSettings={onSettings} /></VStack>}
          </VStack>)}
          <VStack data-right-section gap={2}>
            <Text data-stat-label>WIDGETS</Text>
            <VStack style={{ display: prefs.spectrumExpanded ? undefined : 'none' }}><Visualizer onCollapse={() => setPreferences({ spectrumExpanded: false })} /></VStack>
            {!prefs.spectrumExpanded && <HStack><Button label="Spectrum" size="sm" variant="ghost" icon={<AudioLines />} onClick={() => setPreferences({ spectrumExpanded: true })} /></HStack>}
            <SidebarTools />
          </VStack>
        </VStack>
      </VStack>
    </VStack>
  </VStack>
}
