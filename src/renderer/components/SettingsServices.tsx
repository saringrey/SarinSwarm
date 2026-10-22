import { useEffect, useState } from 'react'
import { HStack, List, ListItem, NumberInput, StatusDot, Switch, Text, TextInput, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import type { NativePermissions, SkillRecord } from '../../shared/bridge'
import { setAutomation, useAutomation } from '../lib/automation'
import { useWorkspace } from '../lib/workspace'
import {OrchestratorSettings} from './OrchestratorSetup'
export default function SettingsServices({section}: {section: 'Connections'|'Skills'|'Automation'}) {
  const prefs = useAutomation()
  const [skills,setSkills] = useState<SkillRecord[]>([])
  const [permissions,setPermissions] = useState<NativePermissions | null>(null)
  const [query,setQuery] = useState('')
  const [error,setError] = useState('')
  const {directory} = useWorkspace()
  async function refresh(): Promise<void> { setError(''); try { if (section === 'Skills') setSkills(await window.swarm?.skills.list(directory) ?? []); if (section === 'Connections') setPermissions(await window.swarm?.native.permissions() ?? null) } catch (failure) {setError(String(failure))} }
  async function access(kind:'screen'|'accessibility'): Promise<void> { try {await window.swarm?.native.settings(kind)} catch(failure) {setError(String(failure))} }
  useEffect(() => {
    void refresh()
    if(section !== 'Connections') return
    const focus = () => {void refresh()}
    window.addEventListener('focus',focus)
    return () => window.removeEventListener('focus',focus)
  },[section,directory])
  return <VStack gap={4}>
    {error && <Text role="alert" style={{color:'var(--color-error)'}}>{error}</Text>}
    {section === 'Connections' && <><Text weight="medium">macOS access</Text>
      <List hasDividers>
        <ListItem label="Screen Recording" description="Capture windows for mirroring." endContent={<StatusDot variant={permissions?.screen === 'granted' ? 'success':'neutral'} label={permissions?.screen ?? (window.swarm ? 'Checking…':'Desktop app required')} />} />
        <ListItem label="Accessibility" description="Control mirrored windows." endContent={<StatusDot variant={permissions?.accessibility ? 'success':'neutral'} label={permissions ? permissions.accessibility ? 'Enabled':'Not enabled' : window.swarm ? 'Checking…':'Desktop app required'} />} />
      </List>
      <HStack gap={2} wrap="wrap"><Button label="Screen Recording" variant="secondary" isDisabled={!window.swarm} onClick={() => void access('screen')} /><Button label="Accessibility" variant="secondary" isDisabled={!window.swarm} onClick={() => void access('accessibility')} /><Button label="Refresh access" variant="ghost" isDisabled={!window.swarm} onClick={() => void refresh()} /></HStack><Text type="supporting" color="secondary">Refresh after changing access. Some apps need a restart; keep the target window open.</Text></>}
    {section === 'Skills' && <><HStack gap={3}><TextInput label="Find a skill" value={query} onChange={setQuery} hasClear /><Button label="Add skill folder" onClick={() => void window.swarm?.skills.add().then(refresh).catch(failure => setError(String(failure)))} /></HStack><Text color="secondary">Choose up to 8 skills for planning and supervision.</Text><List hasDividers density="compact">{skills.filter(item => `${item.name} ${item.description}`.toLowerCase().includes(query.toLowerCase())).map(item => <ListItem key={item.id} label={item.name} description={item.description || item.source} endContent={<Switch label={`Use ${item.name}`} value={prefs.skillIds.includes(item.id)} isDisabled={!prefs.skillIds.includes(item.id) && prefs.skillIds.length >= 8} onChange={enabled => setAutomation({skillIds:enabled ? [...prefs.skillIds,item.id]:prefs.skillIds.filter(id => id !== item.id)})} />} />)}</List>{!skills.length && <Text color="secondary">No skills found. Add a folder containing SKILL.md.</Text>}</>}
    {section === 'Automation' && <><Text color="secondary">Coordinator plans, delegates, integrates, and verifies.</Text><OrchestratorSettings /><HStack gap={4}><NumberInput label="Parallel workers" value={prefs.concurrency} min={1} max={8} hasNumberSteppers onChange={concurrency => setAutomation({concurrency})} /><NumberInput label="Retries" value={prefs.retries} min={0} max={2} hasNumberSteppers onChange={retries => setAutomation({retries})} /><NumberInput label="Agent timeout" units="min" value={prefs.timeoutMinutes} min={1} max={120} onChange={timeoutMinutes => setAutomation({timeoutMinutes})} /></HStack><TextInput label="Custom headless command (JSON arguments)" value={prefs.customArgs} placeholder={'["my-agent", "--prompt", "{prompt}"]'} onChange={customArgs => setAutomation({customArgs})} /><Text type="supporting" color="secondary">One assignment per target. CLI workers use the project directory; native apps use screenshots and input.</Text></>}
  </VStack>
}
