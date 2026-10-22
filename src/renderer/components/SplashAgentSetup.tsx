import { HStack, Selector, Switch, Text, TextInput, VStack } from '@astryxdesign/core'
import { paneLooks, type PaneAppearance } from '../lib/pane-appearance'
import { setPreferences, usePreferences } from '../lib/preferences'
import type { AgentConfig } from '../lib/projects'
import type { AgentPreset } from '../lib/sessions'

/**
 * Per-agent tuning, one dense row per agent. Pane colours and glow live in
 * Settings → Appearance; here you only pick a look and say what each agent does.
 */
export default function SplashAgentSetup({ id, agents, count, harness, command, choices, appearance, onAgent, onCommand, onLook, onIsolated }: {
  id: string
  agents: AgentConfig[]
  count: number
  harness: AgentPreset
  command: string
  choices: { value: AgentPreset; label: string }[]
  appearance: PaneAppearance
  onAgent: (index: number, patch: Partial<AgentConfig>) => void
  onCommand: (command: string) => void
  onLook: (look: Partial<PaneAppearance>) => void
  onIsolated: (isolated: boolean) => void
}) {
  const prefs = usePreferences()
  return (
    <VStack id={id} data-splash-customization gap={2}>
      <HStack gap={2} vAlign="center" aria-label="Default pane look" role="group">
        <Text data-splash-label>LOOK</Text>
        <HStack gap={1}>
          {paneLooks.map(look => (
            <button
              key={look.id}
              type="button"
              data-splash-look={look.id}
              aria-label={look.label}
              title={look.label}
              aria-pressed={appearance.accentColor === look.appearance.accentColor && appearance.backgroundColor === look.appearance.backgroundColor}
              style={{ background: look.appearance.accentColor }}
              onClick={() => onLook(look.appearance)}
            />
          ))}
        </HStack>
      </HStack>
      {harness === 'custom' && <TextInput label="Default custom command" isLabelHidden value={command} placeholder="Custom command, e.g. my-cli --serve" onChange={onCommand} />}
      <VStack gap={1} aria-label="Agent overrides">
        {agents.slice(0, count).map((agent, index) => (
          <VStack key={index} data-splash-agent={index + 1} gap={1}>
            <HStack gap={1.5} vAlign="center">
              <Text data-splash-index>{String(index + 1).padStart(2, '0')}</Text>
              <VStack style={{ width: '38%', flexShrink: 0 }}>
                <Selector label={`Agent ${index + 1} runtime`} isLabelHidden size="sm" value={agent.preset} options={choices} onChange={value => onAgent(index, { preset: value as AgentPreset, app: undefined, custom: value === 'custom' ? agent.custom || command : agent.custom })} />
              </VStack>
              <VStack style={{ flex: 1, minWidth: 0 }}>
                <TextInput label={`Agent ${index + 1} brief`} isLabelHidden size="sm" value={agent.task} placeholder="Brief (optional)" onChange={value => onAgent(index, { task: value.slice(0, 400) })} />
              </VStack>
            </HStack>
            {agent.preset === 'custom' && <TextInput label={`Agent ${index + 1} command`} isLabelHidden size="sm" value={agent.custom} placeholder="Command for this agent" onChange={value => onAgent(index, { custom: value.slice(0, 8192) })} />}
          </VStack>
        ))}
      </VStack>
      <Switch label="Separate git branch per agent" size="sm" description="Each agent works in its own worktree, so changes stay apart and reviewable." value={agents.slice(0, count).every(agent => agent.isolated)} onChange={onIsolated} />
      <Switch label="Show this launcher when the app opens" size="sm" value={prefs.startup === 'setup'} onChange={value => setPreferences({ startup: value ? 'setup' : 'project' })} />
    </VStack>
  )
}
