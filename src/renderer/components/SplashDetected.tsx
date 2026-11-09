import { HStack, Text, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import IconButton from './ui/animated-icon-button'
import { Icons } from '../lib/icons'
import { connectedProviders, signIn, SIGN_INS, type ScanState } from '../lib/providers'
import { coordinatorChoices } from '../../shared/orchestrator-options'
import type { AgentPreset } from '../lib/sessions'
import { presets } from '../lib/sessions'
import { thisMachine } from '../lib/platform'
const { Check, RefreshCw, LogIn, ScanSearch } = Icons

/**
 * What this Mac already has: agent CLIs, which of them can coordinate a swarm,
 * signed-in accounts and local model servers. Picking a CLI makes it the
 * runtime; a CLI that is installed but signed out offers its own sign-in.
 */
export default function SplashDetected({ state, busy, rescan, runtime, onRuntime }: {
  state: ScanState
  busy: boolean
  rescan: () => void
  runtime: AgentPreset
  onRuntime: (preset: AgentPreset) => void
}) {
  const scan = state.scan
  const coordinators = new Set(scan ? coordinatorChoices(scan, connectedProviders()).map(choice => choice.command) : [])
  const signedOut = scan ? SIGN_INS.filter(entry => scan.agents.some(cli => cli.command === entry.cli) && !scan.providers.some(item => item.id === entry.provider)) : []
  const accounts = scan?.providers.filter(item => item.kind !== 'local').length ?? 0
  const servers = scan?.providers.filter(item => item.kind === 'local').map(item => item.name) ?? []
  const summary = state.status === 'error'
    ? `Scan failed: ${state.error}`
    : !scan
      ? `Scanning ${thisMachine()}…`
      : [`${scan.agents.length} agent CLI${scan.agents.length === 1 ? '' : 's'}`, `${accounts} account${accounts === 1 ? '' : 's'}`, ...servers.map(name => `${name} running`)].join(' · ')

  return (
    <VStack data-splash-detected gap={1.5} aria-label={`Detected on ${thisMachine()}`}>
      <HStack gap={1.5} vAlign="center">
        <ScanSearch aria-hidden="true" />
        <Text data-splash-label>DETECTED</Text>
        <Text role="status" type="supporting" color="secondary" maxLines={1} style={{ flex: 1, minWidth: 0 }}>{summary}</Text>
        <IconButton label="Scan again" icon={<RefreshCw />} variant="ghost" size="sm" isDisabled={busy} onClick={rescan} />
      </HStack>
      {scan && scan.agents.length === 0 && <Text type="supporting" color="secondary">No agent CLIs found. A local shell is ready.</Text>}
      {scan && scan.agents.length > 0 && <HStack data-splash-chips gap={1} wrap="wrap">
        {scan.agents.map(cli => {
          const preset = presets.find(item => item.id === cli.command)?.id
          return <Button
            key={cli.command}
            data-detected={cli.command}
            label={coordinators.has(cli.command) ? `${cli.label} · orchestrator` : cli.label}
            icon={<Check />}
            size="sm"
            variant="ghost"
            aria-pressed={preset === runtime}
            isDisabled={!preset}
            onClick={() => { if (preset) onRuntime(preset) }}
          />
        })}
        {signedOut.map(entry => <Button key={entry.cli} data-detected-sign-in={entry.cli} label={`Sign in with ${entry.account}`} icon={<LogIn />} size="sm" variant="ghost" onClick={() => signIn(entry)} />)}
      </HStack>}
    </VStack>
  )
}
