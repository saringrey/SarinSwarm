import { useEffect, useState } from 'react'
import { Dialog, HStack, VStack, StackItem, SideNav, SideNavItem, SideNavSection, Text, Heading, TextInput, NumberInput, Selector, Switch, Slider, Grid } from '@astryxdesign/core'
import Button from './ui/code-button'
import { Icons } from '../lib/icons'
const {RotateCcw, LayoutGrid, Columns3, Rows3, Palette, User, Terminal, Plug, BookOpen, Workflow, Folder, Keyboard, Orbit, Monitor, Info, PanelLeft, SlidersHorizontal, Accessibility, Bookmark} = Icons
import { preferenceDefaults, setPreferences, usePreferences, type Preferences } from '../lib/preferences'
import { useWorkspace } from '../lib/workspace'
import { planSwarm, AGENT_LIMIT } from '../lib/layout'
import type { Project } from '../lib/projects'
import { harnessOptions, type AgentPreset } from '../lib/sessions'
import ConnectPanel from './ConnectPanel'
import type { LayoutPreset } from './DockLayout'
import SettingsServices from './SettingsServices'
import SettingsAppearance from './SettingsAppearance'
import { useAutomation, setAutomation } from '../lib/automation'
import DialogHeader from './ui/dialog-header'
import { isWindows, thisMachine } from '../lib/platform'
const allSections = [
  {name:'Interface',group:'Personalization',icon:SlidersHorizontal,description:'Size, density, notifications and the menu bar.',keywords:'scale zoom control size font text density toolbar labels icons notifications menu bar dock badge tray'},
  {name:'Appearance',group:'Personalization',icon:Palette,description:'Themes, surfaces, background, motion and effects.',keywords:'theme colors borders corners contrast brightness shader dithering noise palette accent font glass blur flower glow particles intro experimental panes'},
  {name:'Sidebar & widgets',group:'Personalization',icon:PanelLeft,description:'Navigation and optional widgets.',keywords:'navigation rail icons expand collapse spectrum audio notes spotify tools'},
  {name:'Accessibility',group:'Personalization',icon:Accessibility,description:'Motion and readability, on your terms.',keywords:'reduced motion icon animation readability'},
  {name:'Layout Defaults',group:'Workspace',icon:LayoutGrid,description:'Arrange agents into the workspace you need.',keywords:'panes grids split arrangements'},
  {name:'Saved layouts',group:'Workspace',icon:Bookmark,description:'Keep arrangements you want to return to.',keywords:'presets save load rename delete restore resume'},
  {name:'Projects & startup',group:'Workspace',icon:Folder,description:'Your project and how the app opens.',keywords:'directory launch restore open create'},
  {name:'Setup experience',group:'Workspace',icon:Orbit,description:'Choose how your workspace opens.',keywords:'splash startup welcome project'},
  {name:'Agents',group:'Agents & tools',icon:Terminal,description:'Defaults for new agents and harnesses.',keywords:'harness default count command programs'},
  {name:'Connections',group:'Agents & tools',icon:Plug,description:'Provider access and installed harnesses.',keywords:'providers models api keys subscriptions local'},
  {name:'Automation',group:'Agents & tools',icon:Workflow,description:'Coordinate, supervise, and retry parallel work.',keywords:'orchestrator coordinator workers retries timeout master prompt model'},
  {name:'Skills',group:'Agents & tools',icon:BookOpen,description:'Instructions available to your agents.',keywords:'folders instructions discovery'},
  {name:'Terminal',group:'Agents & tools',icon:Terminal,description:'Type, cursor, and terminal history.',keywords:'font size line height cursor scrollback'},
  {name:'macOS apps',group:'Agents & tools',icon:Monitor,description:'Live app mirrors and native control.',keywords:'permissions screen recording accessibility mirror native mouse keyboard'},
  {name:'Account',group:'System',icon:User,description:'Your local workspace profile.',keywords:'profile display name'},
  {name:'Keyboard shortcuts',group:'System',icon:Keyboard,description:'Move through the workspace from your keyboard.',keywords:'hotkeys commands focus navigation'},
  {name:'About',group:'System',icon:Info,description:'Version, platform, and local storage.',keywords:'version platform storage privacy'}
]
// Native app mirroring is macOS-only until the Windows helper exists.
const sections = allSections.filter(s => !(isWindows() && s.name === 'macOS apps'))

const layoutPresets: { id: LayoutPreset; name: string; hint: string }[] = [
  { id: 'matrix', name: 'Agent grid', hint: 'Four agents with widgets' },
  { id: 'focus', name: 'Single focus', hint: 'One agent with widgets' },
  { id: 'dual', name: 'Dual split', hint: 'Two agents with widgets' },
  { id: 'wide', name: 'Full width', hint: 'Two agents' },
  { id: 'solo', name: 'Solo', hint: 'One full-width agent' }
]
export interface SettingsProps {
  initialSection?:string
  project: Project | null
  onSetup: () => void
  savedNames: string[]
  draftName: string
  /** Why the layout name is unusable, shown beside the field rather than only in a toast. */
  nameProblem: string
  grid: { columns: number; rows: number }
  swarmSize: number
  onClose: () => void
  onDraftName: (value: string) => void
  onGrid: (grid: { columns: number; rows: number }) => void
  onSwarmSize: (count: number) => void
  onPreset: (preset: LayoutPreset) => void
  onGridApply: () => void
  onSwarmApply: () => void
  onSplit: (side: 'right' | 'below') => void
  onAddTab: () => void
  onFocus: () => void
  onSave: () => void
  onLoad: (name: string) => void
  onResume: () => void
  onRemove: (name: string) => void
  onRename: (from: string, to: string) => void
}

export default function Settings(p: SettingsProps) {
  const [section, setSection] = useState(p.initialSection === 'Shaders' ? 'Appearance' : p.initialSection ?? 'Interface')
  const [query, setQuery] = useState('')
  const [version, setVersion] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [name, setName] = useState('')
  const prefs = usePreferences()
  const automation = useAutomation()
  const { notify } = useWorkspace()
  useEffect(() => {
    if(section !== 'About' || !window.swarm) return
    let alive = true
    void window.swarm.app.info().then(info => {if(alive) setVersion(info.version)}).catch(error => {if(alive) notify(String(error),'error')})
    return () => {alive=false}
  },[section,notify])
  const matches = sections.filter(s => query.toLowerCase().trim().split(/\s+/).every(term => `${s.name} ${s.description} ${s.keywords}`.toLowerCase().includes(term)))
  const plan = planSwarm(p.swarmSize)
  function patch(value: Partial<Preferences>) { try { setPreferences(value) } catch (error) { notify(`Settings could not be saved: ${String(error)}`, 'error') } }
  return <Dialog data-spring-dialog isOpen onOpenChange={open => { if (!open) p.onClose() }} width={1080} maxHeight="90dvh" padding={0} aria-label="Settings">
    <HStack height="var(--swarm-settings-height)" vAlign="stretch">
      <SideNav aria-label="Settings sections" style={{ width: 'var(--swarm-rail)', flexShrink: 0, background:'var(--color-background-surface)', borderRight: 'var(--border-width) solid var(--color-border)' }} header={<VStack padding={4} gap={3}><Text weight="semibold">Settings</Text><TextInput label="Find a setting" isLabelHidden placeholder="Find a setting…" value={query} onChange={setQuery} onEnter={() => { if (matches[0]) setSection(matches[0].name) }} hasClear /></VStack>}>
        {[...new Set(matches.map(item => item.group))].map(group => <SideNavSection key={group} title={group}>
          {matches.filter(item => item.group === group).map(item => <SideNavItem key={item.name} label={item.name} icon={item.icon} isSelected={section === item.name} onClick={() => setSection(item.name)} />)}
        </SideNavSection>)}
        {!matches.length && <VStack padding={4}><Text type="supporting" color="secondary">No matching settings.</Text></VStack>}
      </SideNav>
      <VStack style={{ flex: 1, minWidth: 0 }}>
        <DialogHeader title={section} closeLabel="Close settings" onClose={p.onClose} />
        <StackItem size="fill" isScrollable><VStack paddingInline={5} paddingBlockEnd={5} gap={5}>
          {section === 'Interface' && <>
            <HStack padding={4} gap={4} style={{background:'var(--color-background-muted)',borderRadius:'var(--radius-container)'}}>
              <Monitor style={{width:'var(--size-element-sm)',height:'var(--size-element-sm)',strokeWidth:'var(--swarm-icon-stroke)',flexShrink:0}} />
              <VStack gap={1}><Text weight="medium">Workspace preview</Text><Text type="supporting" color="secondary">Controls {Math.round(prefs.uiScale * 100)}% · Text {prefs.interfaceFontSize}px</Text></VStack>
            </HStack>
            <Slider label="Control scale" description="Make controls and spacing larger while keeping your text small." value={prefs.uiScale} min={0.9} max={1.3} step={0.05} valueDisplay="text" formatValue={(v:number) => `${Math.round(v * 100)}%`} onChange={(uiScale:number) => patch({uiScale})} />
            <NumberInput label="Interface text size" description="Independent of terminal text and control scale." value={prefs.interfaceFontSize} min={11} max={18} units="px" hasNumberSteppers onChange={interfaceFontSize => patch({interfaceFontSize})} />
            <Selector label="Interface density" value={prefs.density} options={[{value:'comfortable',label:'Comfortable'},{value:'compact',label:'Compact'}]} onChange={v => patch({density:v as Preferences['density']})} />
            <Switch label="Show toolbar labels" labelPosition="start" labelSpacing="spread" width="100%" description="Choose labeled workspace controls where available. Pane tools live in their options menu." value={prefs.toolbarLabels} onChange={toolbarLabels => patch({toolbarLabels})} />
            <Switch label="Notify when agents finish or need you" labelPosition="start" labelSpacing="spread" width="100%" description="Only while SarinSwarm is in the background. Click a notification to jump to the agent." value={prefs.notifications} onChange={notifications => patch({notifications})} />
            <Switch label="Show in the menu bar" labelPosition="start" labelSpacing="spread" width="100%" description="Live agent statuses, plus pause and stop for the current run. The Dock badge counts agents waiting on you." value={prefs.menuBar} onChange={menuBar => patch({menuBar})} />
            <Button label="Reset interface" icon={<RotateCcw />} variant="ghost" onClick={() => patch({uiScale:preferenceDefaults.uiScale,interfaceFontSize:preferenceDefaults.interfaceFontSize,density:preferenceDefaults.density,toolbarLabels:preferenceDefaults.toolbarLabels})} />
          </>}
          {section === 'Sidebar & widgets' && <>
            <Selector label="Navigation style" value={prefs.navigation} options={[{value:'icons',label:'Icon rail'},{value:'expanded',label:'Expanded with labels'}]} onChange={v => patch({navigation:v as Preferences['navigation']})} />
            <Text type="supporting" color="secondary">Collapse the rail to icons.</Text>
            <Switch label="Expand Spectrum" labelPosition="start" labelSpacing="spread" width="100%" description="Show the audio tool when navigation is expanded." value={prefs.spectrumExpanded} onChange={spectrumExpanded => patch({spectrumExpanded})} />
            <Switch label="Show notes" value={prefs.scratchpadVisible} onChange={scratchpadVisible=>patch({scratchpadVisible})}/>
            {!isWindows() && <Switch label="Show Spotify" value={prefs.spotifyVisible} onChange={spotifyVisible=>patch({spotifyVisible})}/>}
            <Switch label="Sidebar sections collapsible" value={prefs.collapsibleSidebar ?? true} onChange={collapsibleSidebar => patch({collapsibleSidebar})} description="Allow collapsing Projects and Apps sections in the sidebar." />
            <Button label="Reset sidebar" icon={<RotateCcw />} variant="ghost" onClick={() => patch({navigation:preferenceDefaults.navigation,spectrumExpanded:preferenceDefaults.spectrumExpanded,scratchpadVisible:preferenceDefaults.scratchpadVisible,spotifyVisible:preferenceDefaults.spotifyVisible, collapsibleSidebar: preferenceDefaults.collapsibleSidebar})} />
          </>}
          {section === 'Accessibility' && <>
            <Switch label="Reduced motion" labelPosition="start" labelSpacing="spread" width="100%" description="Use immediate transitions throughout the interface. Your system's reduced motion preference is also respected." value={prefs.reducedMotion} onChange={reducedMotion => patch({reducedMotion})} />
            <Switch label="Rest decoration in the background" labelPosition="start" labelSpacing="spread" width="100%" description="Background motion holds still while Swarm is behind another app, which saves most of the graphics work. Agents, status and terminals keep updating." value={prefs.restWhenBehind} onChange={restWhenBehind => patch({restWhenBehind})} />
            <Switch label="Animate icons on hover" labelPosition="start" labelSpacing="spread" width="100%" description="A small hover response for every icon inside a control. Turn this off to keep icons still." value={prefs.iconAnimation} isDisabled={prefs.reducedMotion} disabledMessage="Turn off Reduced motion to enable icon animation." onChange={iconAnimation => patch({iconAnimation})} />
            <HStack gap={2} wrap="wrap"><Button label="Adjust text and controls" variant="ghost" onClick={() => setSection('Interface')} /><Button label="Adjust contrast" variant="ghost" onClick={() => setSection('Appearance')} /></HStack>
          </>}
          {section === 'Account' && <><TextInput label="Display name" value={automation.displayName} onChange={displayName => setAutomation({displayName})} /><Text type="supporting" color="secondary">Local workspace · providers bill AI usage.</Text><Button label="Connections" onClick={() => setSection('Connections')} /></>}
          {section === 'Skills' && <SettingsServices section="Skills" />}
          {section === 'Automation' && <SettingsServices section="Automation" />}
          {section === 'macOS apps' && <><Text color="secondary">Open an app pane to mirror and control its window.</Text><SettingsServices section="Connections" /></>}
          {section === 'Setup experience' && <>
            <Switch label="Show project setup on launch" value={prefs.startup === 'setup'} onChange={enabled => patch({startup:enabled ? 'setup':'project'})} description="Open project setup at launch." />
            <Button label="Open setup" onClick={p.onSetup} />
          </>}
          {section === 'About' && <><Text type="code">Version · {version || (window.swarm ? 'Loading…' : 'Browser preview')}</Text><Text type="code">Platform · {window.swarm?.platform ?? 'Browser'}</Text><Text color="secondary">Projects stay on {thisMachine()}. Provider discovery shows fingerprints, not keys.</Text><HStack gap={2}><Button label="Providers" onClick={() => setSection('Connections')} />{!isWindows() && <Button label="macOS access" onClick={() => setSection('macOS apps')} />}</HStack></>}
          {section === 'Keyboard shortcuts' && <><Text>⌘ K · Launchpad</Text><Text>⌘ , · Settings</Text><Text>⌘ B · Sidebar</Text><Text>⌘ ] · Add agent</Text><Text>⌘ \ · Focus pane</Text><Text>⌘ ⇧ F · Focus mode</Text></>}
          {section === 'Appearance' && <SettingsAppearance prefs={prefs} patch={patch} initialTab={p.initialSection === 'Shaders' ? 'Background' : 'Theme'} />}
          {section === 'Terminal' && <><Text color="secondary">Applies immediately.</Text><Selector label="Font family" value={prefs.fontFamily} options={[{value:'system',label:'System monospace'},{value:'menlo',label:'Menlo'},{value:'consolas',label:'Consolas'}]} onChange={v => patch({fontFamily:v as Preferences['fontFamily']})} /><HStack gap={4}><NumberInput label="Font size" min={10} max={24} value={prefs.fontSize} onChange={v => patch({fontSize:v})} units="px" hasNumberSteppers /><NumberInput label="Line height" min={1} max={2} step={0.05} value={prefs.lineHeight} onChange={v => patch({lineHeight:v})} /></HStack><Selector label="Cursor style" value={prefs.cursorStyle} options={['bar','block','underline']} onChange={v => patch({cursorStyle:v as Preferences['cursorStyle']})} /><Switch label="Blinking cursor" value={prefs.cursorBlink} onChange={v => patch({cursorBlink:v})} /><NumberInput label="Scrollback lines" value={prefs.scrollback} min={100} max={50000} step={100} onChange={v => patch({scrollback:v})} /><Button label="Reset terminal settings" onClick={() => patch({fontFamily:'system',fontSize:13,lineHeight:1.4,cursorStyle:'bar',cursorBlink:true,scrollback:5000})} /></>}
          {section === 'Agents' && <><Text color="secondary">Defaults for new agents. Existing panes stay unchanged.</Text><NumberInput label="Default agent count" value={prefs.defaultCount} min={1} max={24} hasNumberSteppers onChange={v => patch({defaultCount:v})} /><Selector hasSearch searchPlaceholder="Search agents" label="Default harness" value={prefs.defaultHarness} options={harnessOptions} onChange={v => patch({defaultHarness:v as AgentPreset})} />{prefs.defaultHarness === 'custom' && <TextInput label="Default custom command" value={prefs.defaultCommand} onChange={v => patch({defaultCommand:v})} description="Used when you press Play." />}<Button label="Configure project agents" onClick={p.onSetup} /><Button label="Connections" variant="ghost" onClick={() => setSection('Connections')} /></>}
          {section === 'Projects & startup' && <><Text type="label">CURRENT PROJECT</Text><Heading level={2}>{p.project?.name ?? 'No project selected'}</Heading><Text type="code" color="secondary">{p.project?.path ?? 'Select or create a project to get started.'}</Text><Button label="Select or create project" onClick={p.onSetup} /><Selector label="On startup" value={prefs.startup} options={[{value:'project',label:'Restore the last project'},{value:'setup',label:'Always show project setup'}]} onChange={v => patch({startup:v as Preferences['startup']})} /><Text color="secondary">Processes stay stopped until Play. Incomplete setup reopens automatically.</Text></>}
          {section === 'Layout Defaults' && <>
            <VStack gap={2}>
              <Text type="label" color="secondary">NEW SWARM ARRANGEMENT</Text>
              <HStack gap={2} role="group" aria-label="New swarm arrangement">
                {([{ value: 'balanced', label: 'Grid', icon: <LayoutGrid /> }, { value: 'columns', label: 'Columns', icon: <Columns3 /> }, { value: 'rows', label: 'Rows', icon: <Rows3 /> }] as const).map(option => <Button key={option.value} data-arrangement={option.value} label={option.label} icon={option.icon} variant={prefs.paneArrangement === option.value ? 'secondary' : 'ghost'} aria-pressed={prefs.paneArrangement === option.value} onClick={() => patch({ paneArrangement: option.value })} />)}
              </HStack>
              <Text type="supporting" color="secondary">How agents are laid out when the launcher starts a swarm.</Text>
            </VStack>
            <HStack gap={2} wrap="wrap"><Button label="Split right" onClick={() => p.onSplit('right')} /><Button label="Split below" onClick={() => p.onSplit('below')} /><Button label="New tab" onClick={p.onAddTab} /><Button label="Focus panel" onClick={p.onFocus} /></HStack>
            <HStack gap={3} vAlign="end"><NumberInput label="Columns" value={p.grid.columns} min={1} max={4} onChange={v => p.onGrid({...p.grid,columns:v})} /><NumberInput label="Rows" value={p.grid.rows} min={1} max={4} onChange={v => p.onGrid({...p.grid,rows:v})} /><Button label="Build grid" onClick={p.onGridApply} /></HStack>
            <VStack gap={2}>
              <HStack gap={3} vAlign="end"><NumberInput label="Agent count" value={p.swarmSize} min={1} max={AGENT_LIMIT} hasNumberSteppers onChange={v => p.onSwarmSize(Math.min(AGENT_LIMIT, Math.max(1, Math.round(v))))} /><Button label="Apply layout" onClick={p.onSwarmApply} /></HStack>
              <Text type="supporting" color="secondary">Best fit · {plan.columns} × {plan.rows}{plan.overflow ? ` + ${plan.overflow}` : ''}</Text>
            </VStack>
            <VStack gap={3}><Text type="label" color="secondary">STARTER ARRANGEMENTS</Text><Grid columns={2} gap={2}>{layoutPresets.map(l => <Button key={l.id} label={l.name} variant="ghost" onClick={() => p.onPreset(l.id)}><VStack gap={2} hAlign="start" padding={2}><Text>{l.name}</Text><Text type="supporting" color="secondary">{l.hint}</Text></VStack></Button>)}</Grid></VStack>
          </>}
          {section === 'Saved layouts' && <>
            <VStack gap={3}><Text type="label" color="secondary">SAVED LAYOUTS</Text><Text color="secondary">Restoring a layout never starts processes.</Text><Button label="Resume previous session" icon={<RotateCcw />} onClick={p.onResume} />{!p.savedNames.length && <Text color="secondary">Save a layout to reuse it.</Text>}{p.savedNames.map(n => <HStack key={n} gap={2} hAlign="between">{renaming === n ? <><TextInput label={`Rename ${n}`} value={name} onChange={setName} /><Button label="Save name" onClick={() => {p.onRename(n,name);setRenaming(null)}} /><Button label="Cancel" onClick={() => setRenaming(null)} /></> : <><Button label={`Load ${n}`} variant="ghost" onClick={() => p.onLoad(n)} /><HStack gap={2}><Button label={`Rename ${n}`} variant="ghost" onClick={() => {setRenaming(n);setName(n)}} /><Button label={`Delete ${n}`} variant="ghost" onClick={() => p.onRemove(n)} /></HStack></>}</HStack>)}</VStack>
            <HStack gap={3} vAlign="end"><TextInput label="Layout preset name" value={p.draftName} onChange={p.onDraftName} onEnter={p.onSave}
              status={p.nameProblem ? { type: 'error', message: p.nameProblem } : undefined} /><Button label="Save layout" onClick={p.onSave} /></HStack>
          </>}
          {section === 'Connections' && <><ConnectPanel compact /><SettingsServices section="Connections" /></>}
        </VStack></StackItem>
        <HStack padding={4} gap={2} style={{ borderTop: 'var(--border-width) solid var(--color-border)' }}><Text type="supporting" color="secondary">Changes apply live and are saved on this device.</Text></HStack>
      </VStack>
    </HStack>
  </Dialog>
}
