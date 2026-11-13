import { useEffect, useState } from 'react'
import { HStack, List, ListItem, NumberInput, StatusDot, Text, TextInput, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import type { NativePermissions } from '../../shared/bridge'
import { setAutomation, useAutomation } from '../lib/automation'
import { useWorkspace } from '../lib/workspace'
import {OrchestratorSettings} from './OrchestratorSetup'
import {SkillRows,useSkills} from './SkillPicker'
import { InlineMessage } from './ui/feedback'
export default function SettingsServices({section}: {section: 'Connections'|'Skills'|'Automation'}) {
  const prefs = useAutomation()
  const skillSet = useSkills()
  const [permissions,setPermissions] = useState<NativePermissions | null>(null)
  const [query,setQuery] = useState('')
  const [error,setError] = useState('')
  const {directory} = useWorkspace()
  async function refresh(): Promise<void> { setError(''); try { if (section === 'Connections') setPermissions(await window.swarm?.native.permissions() ?? null) } catch (failure) {setError(String(failure))} }
  async function access(kind:'screen'|'accessibility'): Promise<void> { try {await window.swarm?.native.settings(kind)} catch(failure) {setError(String(failure))} }
  useEffect(() => {
    void refresh()
    if(section !== 'Connections') return
    const focus = () => {void refresh()}
    window.addEventListener('focus',focus)
    return () => window.removeEventListener('focus',focus)
  },[section,directory])
  return <VStack gap={4}>
    {error && <InlineMessage>{error}</InlineMessage>}
    {section === 'Connections' && <><Text weight="medium">macOS access</Text>
      <List hasDividers>
        <ListItem label="Screen Recording" description="Capture windows for mirroring." endContent={<StatusDot variant={permissions?.screen === 'granted' ? 'success':'neutral'} label={permissions?.screen ?? (window.swarm ? 'Checking…':'Desktop app required')} />} />
        <ListItem label="Accessibility" description="Control mirrored windows." endContent={<StatusDot variant={permissions?.accessibility ? 'success':'neutral'} label={permissions ? permissions.accessibility ? 'Enabled':'Not enabled' : window.swarm ? 'Checking…':'Desktop app required'} />} />
      </List>
      {permissions?.signed === false && <InlineMessage>This copy of SarinSwarm is not fully signed, so macOS will not keep these permissions. Install a finished build again.</InlineMessage>}
      <HStack gap={2} wrap="wrap"><Button label="Screen Recording" variant="secondary" isDisabled={!window.swarm} onClick={() => void access('screen')} /><Button label="Accessibility" variant="secondary" isDisabled={!window.swarm} onClick={() => void access('accessibility')} /><Button label="Refresh access" variant="ghost" isDisabled={!window.swarm} onClick={() => void refresh()} /><Button label="Fix access that won't stick" variant="ghost" isDisabled={!window.swarm} onClick={() => void window.swarm?.native.repair().catch(failure => setError(String(failure)))} /><Button label="Relaunch SarinSwarm" variant="ghost" isDisabled={!window.swarm} onClick={() => void window.swarm?.native.relaunch()} /></HStack><Text type="supporting" color="secondary">Refresh after changing access. Some apps need a restart; keep the target window open.</Text></>}
    {section === 'Skills' && <><Text color="secondary">Skills are instructions your orchestrator follows. Built-in skills for running parallel agents come first; add your own folders with a SKILL.md. Pick up to 8.</Text><HStack gap={3}><TextInput label="Find a skill" value={query} onChange={setQuery} hasClear /><Button label="Add skill folder" onClick={() => void skillSet.add()} /></HStack><SkillRows skills={skillSet.skills} query={query} />{!skillSet.skills.length && <Text color="secondary">No skills found. Add a folder containing SKILL.md.</Text>}</>}
    {section === 'Automation' && <><Text color="secondary">Coordinator plans, delegates, integrates, and verifies.</Text><OrchestratorSettings /><HStack gap={4}><NumberInput label="Parallel workers" value={prefs.concurrency} min={1} max={8} hasNumberSteppers onChange={concurrency => setAutomation({concurrency})} /><NumberInput label="Retries" value={prefs.retries} min={0} max={2} hasNumberSteppers onChange={retries => setAutomation({retries})} /><NumberInput label="Agent timeout" units="min" value={prefs.timeoutMinutes} min={1} max={120} onChange={timeoutMinutes => setAutomation({timeoutMinutes})} /></HStack><TextInput label="Custom headless command (JSON arguments)" value={prefs.customArgs} placeholder={'["my-agent", "--prompt", "{prompt}"]'} onChange={customArgs => setAutomation({customArgs})} /><Text type="supporting" color="secondary">One assignment per target. CLI workers use the project directory; native apps use screenshots and input.</Text></>}
  </VStack>
}
