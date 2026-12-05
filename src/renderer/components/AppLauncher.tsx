import IconButton from './ui/animated-icon-button'
import { useEffect, useRef, useState } from 'react'
import { Icons } from '../lib/icons'
const {AppWindow, ArrowLeft, BrainCircuit, Plus, RefreshCw, Terminal, TriangleAlert} = Icons
import { Dialog, Grid, HStack, SegmentedControl, SegmentedControlItem, StackItem, Text, TextInput, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import type { ModelRecord, NativeAppRecord, NativeWindow } from '../../shared/bridge'
import { useWorkspace } from '../lib/workspace'
import { presets, type AgentPreset } from '../lib/sessions'
import { useProviderScan,connectedProviders } from '../lib/providers'
import { knownModels } from '../../shared/orchestrator-options'
import { appWindows } from '../lib/automation'
import DialogHeader from './ui/dialog-header'
import { isWindows } from '../lib/platform'
import { InlineMessage } from './ui/feedback'
// Launching apps by bundle is macOS-only; Windows mirrors any open window.
const launcherTabs = () => isWindows() ? ['Agents','Models','Windows'] : ['Apps','Agents','Models','Windows']
/** Electron prefixes every IPC failure; the user only needs the reason. */
const reason = (failure: unknown) => String(failure).replace(/^Error: /, '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
interface Props { initialTab?:string; onClose(): void; onAgent(preset: AgentPreset,model?: string): void; onMirror(window: NativeWindow): void }
export default function AppLauncher({onClose,onAgent,onMirror,initialTab='Apps'}: Props) {
  const [apps,setApps] = useState<NativeAppRecord[]>([])
  const [windows,setWindows] = useState<NativeWindow[]>([])
  const [models,setModels] = useState<ModelRecord[]>([])
  const [tab,setTab] = useState(launcherTabs().includes(initialTab) ? initialTab : 'Agents')
  const [query,setQuery] = useState('')
  const [selected,setSelected] = useState<NativeAppRecord | null>(null)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  // Mirroring an app needs Screen Recording; say so up front instead of failing on the first window.
  const [screen,setScreen] = useState<string>('granted')
  // macOS only applies a new Screen Recording grant after a relaunch, so remember it was off.
  const [wasOff,setWasOff] = useState(false)
  const [signed,setSigned] = useState(true)
  async function checkScreen(): Promise<void> { try { const permissions = await window.swarm?.native.permissions(); if (permissions) { setScreen(permissions.screen); setSigned(permissions.signed !== false); if (permissions.screen !== 'granted') setWasOff(true) } } catch { /* the window list will report it */ } }
  useEffect(() => { void checkScreen() },[])
  // While it is off, watch for the grant so the relaunch offer appears on its own.
  useEffect(() => { if (screen === 'granted') return; const timer = setInterval(() => void checkScreen(), 2000); return () => clearInterval(timer) },[screen])
  const operation = useRef(0)
  useEffect(() => () => { operation.current++ },[])
  const { notify } = useWorkspace()
  const scan = useProviderScan()
  async function refresh(): Promise<void> {
    setBusy(true); setError('')
    try { if (window.swarm) { setApps(await window.swarm.apps.list()); if (tab === 'Windows') setWindows(await window.swarm.native.windows()) } }
    catch (failure) { setError(reason(failure)) } finally { setBusy(false) }
  }
  useEffect(() => { void refresh() },[])
  useEffect(() => { if (tab === 'Windows' && window.swarm) void window.swarm.native.windows().then(setWindows).catch(failure => setError(reason(failure))); if (tab === 'Models') { setBusy(true); void window.swarm?.providers.models(connectedProviders()).then(setModels).catch(failure => setError(reason(failure))).finally(() => setBusy(false)) } },[tab,scan.scan?.scannedAt])
  async function open(app: NativeAppRecord,external = false): Promise<void> {
    if (!window.swarm) return
    const current = ++operation.current
    setBusy(true); setError('')
    try {
      if (!app.installed) { await window.swarm.apps.choose(app.id); if (current === operation.current) await refresh(); return }
      const launched = await window.swarm.apps.open(app.id,!external)
      if (current !== operation.current) return
      if (external) { notify(`Opened ${app.name}.`); onClose(); return }
      setSelected(launched); setQuery(''); setTab('Windows')
      const matches = await appWindows(launched,() => current === operation.current)
      if (current !== operation.current) return
      setWindows(matches)
      if (matches.length === 1) { onMirror(matches[0]); onClose() }
    } catch (failure) { if (current === operation.current) setError(reason(failure)) }
    finally { if (current === operation.current) setBusy(false) }
  }
  async function add(): Promise<void> { try { if (await window.swarm?.apps.choose()) await refresh() } catch (failure) { setError(reason(failure)) } }
  const search = query.toLowerCase().trim()
  const matches = (text: string) => text.toLowerCase().includes(search)
  const appList = apps.filter(item => matches(item.name))
  const windowList = windows.filter(item => (!selected || item.appPath === selected.path) && matches(`${item.appName} ${item.title}`))
  // OpenCode's discovered catalog, plus models a harness accepts by name (Gemini 4 Neon through Antigravity CLI, on the Google AI plan).
  const modelList: {id:string;preset:AgentPreset;model:string;name:string;provider:string}[] = [
    ...models.map(item => ({id:item.id,preset:'opencode' as AgentPreset,model:item.id,name:item.name,provider:item.provider})),
    ...(scan.scan?.agents.some(agent => agent.command === 'agy') ? knownModels('agy').map(item => ({id:`agy/${item.value}`,preset:'agy' as AgentPreset,model:item.value,name:item.label,provider:'Antigravity CLI · Google AI plan'})) : [])
  ]
  return <Dialog data-spring-dialog isOpen onOpenChange={open => { if (!open) onClose() }} width={900} maxHeight="88dvh" padding={0} aria-label="Open macOS app">
    <VStack height="min(720px, 84dvh)">
      <DialogHeader title="Launchpad" closeLabel="Close app launcher" onClose={onClose}><IconButton label="Refresh launchpad" tooltip="Refresh" icon={<RefreshCw />} variant="ghost" onClick={() => void refresh()} isDisabled={busy} /></DialogHeader>
      <HStack paddingInline={5} paddingBlockEnd={4} gap={4} wrap="wrap"><SegmentedControl label="Launcher category" value={tab} onChange={next => {operation.current++;setBusy(false);setTab(next);setSelected(null);setQuery('')}}>{launcherTabs().map(name => <SegmentedControlItem key={name} label={name === 'Apps' ? 'Mac Apps':name} value={name} />)}</SegmentedControl><StackItem size="fill" /><TextInput label="Find an app" isLabelHidden value={query} onChange={setQuery} hasClear hasAutoFocus placeholder={`Search ${tab.toLowerCase()}`} /></HStack>
      <StackItem size="fill" isScrollable><VStack paddingInline={5} paddingBlockEnd={5} gap={4}>
        {selected && <HStack gap={2}><IconButton label="All windows" icon={<ArrowLeft />} variant="ghost" onClick={() => setSelected(null)} /><Text weight="medium">Choose a {selected.name} window</Text><StackItem size="fill" /><Button label="Open separately" size="sm" variant="ghost" onClick={() => void open(selected,true)} /></HStack>}
        {busy && <Text role="status" color="secondary">{selected ? `Opening ${selected.name} in a pane…`:'Loading…'}</Text>}
        {window.swarm?.platform === 'darwin' && screen !== 'granted' && <HStack data-permission-banner role="alert" gap={3} padding={3} vAlign="center" wrap="wrap">
          <TriangleAlert aria-hidden="true" />
          <VStack gap={0.5} style={{flex:1,minWidth:200}}><Text weight="medium">Screen Recording is off for SarinSwarm</Text><Text type="supporting" color="secondary">{signed ? <>Apps can still open, but showing them in a pane needs it. Turn it on in Privacy &amp; Security → Screen &amp; System Audio Recording, then quit and reopen SarinSwarm.</> : 'This copy of SarinSwarm is not fully signed, so macOS will not apply the permission even when it shows as on. Install a finished build again.'}</Text></VStack>
          <Button label="Open Screen Recording settings" size="sm" variant="secondary" onClick={() => void window.swarm?.native.settings('screen')} />
          <Button label="Already on? Fix access" size="sm" variant="ghost" onClick={() => void window.swarm?.native.repair()} />
          <Button label="Check again" size="sm" variant="ghost" onClick={() => { void checkScreen(); void refresh() }} />
        </HStack>}
        {window.swarm?.platform === 'darwin' && screen === 'granted' && wasOff && <HStack data-permission-banner data-permission-ready role="status" gap={3} padding={3} vAlign="center" wrap="wrap">
          <VStack gap={0.5} style={{flex:1,minWidth:200}}><Text weight="medium">Screen Recording is on</Text><Text type="supporting" color="secondary">Relaunch SarinSwarm to start showing apps in panes.</Text></VStack><Button label="Relaunch now" size="sm" variant="secondary" onClick={() => void window.swarm?.native.relaunch()} />
        </HStack>}
        {error && <InlineMessage>{error}</InlineMessage>}
        {tab === 'Apps' && <Grid className="launcher-list" columns={{minWidth:250,max:2}} gap={0}>{appList.map(app => <Button key={app.id} className="launcher-item" label={app.name} variant="ghost" isDisabled={busy} onClick={() => void open(app)} style={{height:'auto',minHeight:'var(--size-element-lg)',padding:'var(--spacing-2) var(--spacing-3)',borderRadius:0,borderBottom:'var(--border-width) solid var(--color-border)'}}><HStack width="100%" gap={3} vAlign="center">{app.icon ? <img alt="" src={app.icon} style={{width:22,height:22,objectFit:'contain'}} />:<AppWindow size={18} />}<StackItem size="fill"><VStack gap={0}><Text weight="medium" style={{whiteSpace:'normal',overflowWrap:'anywhere'}}>{app.name}</Text>{!app.installed && <Text type="supporting" color="secondary">Choose .app</Text>}</VStack></StackItem></HStack></Button>)}<Button className="launcher-item launcher-add" label="Add app" variant="ghost" onClick={() => void add()} style={{height:'auto',minHeight:'var(--size-element-lg)',padding:'var(--spacing-2) var(--spacing-3)',borderRadius:0}}><HStack gap={3} vAlign="center"><Plus size={18} /><Text>Add app</Text></HStack></Button></Grid>}
        {tab === 'Agents' && <Grid className="launcher-list" columns={{minWidth:250,max:2}} gap={0}>{presets.filter(item => matches(item.label)).map(item => <Button key={item.id} className="launcher-item" label={`Add ${item.label}`} variant="ghost" onClick={() => {onAgent(item.id);onClose()}} style={{height:'auto',minHeight:'var(--size-element-lg)',padding:'var(--spacing-2) var(--spacing-3)',borderRadius:0,borderBottom:'var(--border-width) solid var(--color-border)'}}><HStack width="100%" gap={3} vAlign="center"><Terminal size={18} /><StackItem size="fill"><VStack gap={0}><Text weight="medium">{item.label}</Text><Text type="supporting" color="secondary">{item.id === 'zsh' || item.id === 'custom' ? 'Local':scan.scan?.agents.some(agent => agent.command === item.command) ? 'Installed':'Install first'}</Text></VStack></StackItem></HStack></Button>)}</Grid>}
        {tab === 'Models' && <><Grid className="launcher-list" columns={{minWidth:250,max:2}} gap={0}>{modelList.filter(item => matches(`${item.provider} ${item.name}`)).map(item => <Button key={item.id} className="launcher-item" label={`Use ${item.id}`} variant="ghost" onClick={() => {onAgent(item.preset,item.model);onClose()}} style={{height:'auto',minHeight:'var(--size-element-lg)',padding:'var(--spacing-2) var(--spacing-3)',borderRadius:0,borderBottom:'var(--border-width) solid var(--color-border)'}}><HStack width="100%" gap={3} vAlign="center"><BrainCircuit size={18} /><StackItem size="fill"><VStack gap={0}><Text weight="medium" style={{whiteSpace:'normal',overflowWrap:'anywhere'}}>{item.name}</Text><Text type="supporting" color="secondary">{item.provider}</Text></VStack></StackItem></HStack></Button>)}</Grid>{!modelList.length && !busy && <Text color="secondary">No models · Configure OpenCode in Connections, or install Antigravity CLI.</Text>}</>}
        {tab === 'Windows' && <Grid className="launcher-list" columns={{minWidth:300,max:2}} gap={0}>{windowList.map(item => <Button key={item.id} className="launcher-item" label={`Mirror ${item.appName}: ${item.title}`} variant="ghost" onClick={() => {onMirror(item);onClose()}} style={{height:'auto',minHeight:'var(--size-element-lg)',padding:'var(--spacing-2) var(--spacing-3)',borderRadius:0,borderBottom:'var(--border-width) solid var(--color-border)'}}><HStack width="100%" gap={3} vAlign="center">{item.preview && <img src={item.preview} alt={`${item.appName} window preview`} style={{width:78,height:48,objectFit:'cover',borderRadius:'var(--radius-sm)'}} />}<StackItem size="fill"><VStack gap={0}><Text weight="medium">{item.appName}</Text><Text type="supporting" color="secondary" style={{whiteSpace:'normal',overflowWrap:'anywhere'}}>{item.title}</Text></VStack></StackItem></HStack></Button>)}</Grid>}
        {tab === 'Apps' && !appList.length && !busy && <Text type="supporting" color="secondary">No matching apps.</Text>}
        {tab === 'Windows' && !windowList.length && !busy && <VStack gap={2} hAlign="center" padding={4}><AppWindow /><Text>No open windows.</Text>{!isWindows() && <Button label="Screen Recording settings" variant="ghost" onClick={() => void window.swarm?.native.settings('screen')} />}</VStack>}
        {!window.swarm && <Text color="secondary">Apps and live windows are available in the macOS desktop app.</Text>}
      </VStack></StackItem>
    </VStack>
  </Dialog>
}
