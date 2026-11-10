import { useEffect, useState } from 'react'
import { Icons } from '../lib/icons'
const {Plus, RefreshCw, Trash2, LogIn, LogOut, Check} = Icons
import { VStack, HStack, StackItem, Text, Button, IconButton, Switch, TextInput, Selector } from '@astryxdesign/core'
import { connectedProviders, isConnected, setConnectedProviders, signIn, signOut, SIGN_INS, useProviderScan, type ProviderRecord } from '../lib/providers'
import { useWorkspace } from '../lib/workspace'
import { InlineMessage } from './ui/feedback'

/**
 * The "connect a model" half of the welcome screen.
 *
 * It REPORTS what this machine can already reach, offers sign-in through each
 * CLI's own browser login (run in a workspace pane, so the app never sees the
 * login), lets you add a key you have to paste in, and records which saved keys
 * new agents should receive. It never holds a key: adding one seals it with the
 * OS keychain in the main process and hands back a fingerprint.
 *
 * The default state is "everything found is connected". A first run should end
 * in a working swarm, and making a user untick four providers before they can
 * press play is a decision nobody asked for.
 */

const KIND_LABEL: Record<ProviderRecord['kind'], string> = {
  subscription: 'Subscription',
  'api-key': 'API key',
  local: 'Local'
}

const BLANK = { name: '', baseUrl: '', apiKey: '', env: 'OPENAI_API_KEY' }

export default function ConnectPanel(_props: { compact?: boolean }) {
  const { status, scan, error, rescan, busy } = useProviderScan()
  const [connected, setConnected] = useState<string[] | null>(connectedProviders)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState(BLANK)
  const [problem, setProblem] = useState('')
  const [names, setNames] = useState<string[]>([])
  const { notify } = useWorkspace()

  useEffect(() => { void window.swarm?.providers.envNames().then(setNames).catch(() => setNames([])) }, [])
  // Coming back from a browser sign-in is the moment new credentials appear, but
  // focus also fires on every app switch, so rescan at most twice a minute.
  const scannedAt = scan?.scannedAt ?? 0
  useEffect(() => {
    const onFocus = () => { if (Date.now() - scannedAt > 30_000) rescan() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [rescan, scannedAt])

  // Once a scan lands, adopt its ids as the connected set if the user has never
  // chosen. Written back explicitly so a later removal stays a removal.
  useEffect(() => {
    if (!scan) return
    setConnected(current => current ?? scan.providers.map(item => item.id))
  }, [scan])

  function toggle(id: string): void {
    setConnected(current => {
      const base = current ?? (scan?.providers.map(item => item.id) ?? [])
      const next = base.includes(id) ? base.filter(item => item !== id) : [...base, id]
      setConnectedProviders(next)
      return next
    })
  }

  async function add(): Promise<void> {
    if (!window.swarm) { setProblem('Adding a provider needs the desktop app.'); return }
    setProblem('')
    try {
      const created = await window.swarm.providers.add(draft)
      setDraft(BLANK)
      setAdding(false)
      setConnected(current => {
        const next = [...new Set([...(current ?? scan?.providers.map(item => item.id) ?? []), created.id])]
        setConnectedProviders(next)
        return next
      })
      rescan()
      notify(`Provider added: ${created.name}`)
    } catch (failure) { setProblem(String(failure)) }
  }

  async function remove(id: string): Promise<void> {
    if (!window.swarm) return
    try {
      await window.swarm.providers.remove({ id })
      setConnected(current => { const next = (current ?? []).filter(item => item !== id); setConnectedProviders(next); return next })
      rescan()
      notify('Provider removed.')
    } catch (failure) { notify(String(failure)) }
  }

  const providers = scan?.providers ?? []
  const chosen = providers.filter(item => !item.saved || isConnected(item.id, connected)).length

  const missing = SIGN_INS.filter(entry => !scan?.agents.some(cli => cli.command === entry.cli))
  return <VStack gap={4}>
    <VStack data-sign-in gap={2}>
      <Text type="label" color="secondary">SIGN IN WITH YOUR ACCOUNT</Text>
      <HStack gap={2} wrap="wrap">
        {SIGN_INS.map(entry => {
          const installed = scan?.agents.some(cli => cli.command === entry.cli) ?? false
          const signedIn = providers.some(item => item.id === entry.provider)
          return <HStack key={entry.cli} gap={1}>
            <Button data-sign-in-account={entry.cli} label={signedIn ? `${entry.account} connected` : `Sign in with ${entry.account}`} icon={signedIn ? <Check /> : <LogIn />} variant={signedIn ? 'ghost' : 'secondary'} isDisabled={!installed} onClick={() => signIn(entry)} />
            {signedIn && installed && entry.signOut && <IconButton label={`Sign out of ${entry.account}`} icon={<LogOut />} variant="ghost" onClick={() => { if (window.confirm(`Sign out of ${entry.account}? Agents using it will need you to sign in again.`)) signOut(entry) }} />}
          </HStack>
        })}
      </HStack>
      <Text type="supporting" color="secondary">Opens the CLI’s own browser sign-in in a workspace pane. No keys to type.{SIGN_INS.find(entry => entry.note)?.note ? ` ${SIGN_INS.find(entry => entry.note)!.note}` : ''}</Text>
      {status === 'ready' && missing.length > 0 && <Text type="supporting" color="secondary">Install {missing.map(entry => entry.cli).join(', ')} to sign in with {missing.map(entry => entry.account).join(' or ')}.</Text>}
    </VStack>
    <HStack hAlign="between" gap={3}><Text role="status" color="secondary">{status === 'scanning' ? 'Scanning this machine…' : status === 'error' ? `Scan failed: ${error}` : `${providers.length} providers · ${chosen} connected`}</Text><Button label="Re-scan" icon={<RefreshCw />} onClick={rescan} isLoading={busy} /></HStack>
    {!busy && !providers.length && <Text color="secondary">Nothing found yet. Add a provider below, or use a local shell.</Text>}
    {providers.map(item => <HStack key={item.id} gap={3} paddingBlock={3} style={{ borderBottom:'var(--border-width) solid var(--color-border)' }}><StackItem size="fill"><VStack gap={1}><Switch label={item.name} value={!item.saved || isConnected(item.id,connected)} isDisabled={!item.saved} onChange={() => toggle(item.id)} /><Text type="supporting" color="secondary">{KIND_LABEL[item.kind]} · {item.detail}</Text><Text type="code" color="secondary">{item.env} {item.fingerprint}</Text>{!item.saved && <Text type="supporting" color="secondary">Managed by CLI or environment.</Text>}</VStack></StackItem>{item.saved && <IconButton label={`Remove ${item.name}`} icon={<Trash2 />} variant="ghost" onClick={() => void remove(item.id)} />}</HStack>)}
    <VStack gap={2}><Text type="label" color="secondary">HARNESSES</Text><Text color="secondary">{scan?.agents.map(cli => cli.label).join(' · ') || 'No CLIs found · Local shell available.'}</Text></VStack>
    {!adding ? <Button label="Add provider" icon={<Plus />} onClick={() => setAdding(true)} /> : <VStack gap={3}>
      <TextInput label="Provider name" value={draft.name} onChange={v => setDraft({...draft,name:v.slice(0,60)})} />
      <TextInput label="Provider base URL" isOptional value={draft.baseUrl} onChange={v => setDraft({...draft,baseUrl:v.slice(0,300)})} placeholder="https://api.example.com/v1" />
      <TextInput label="Provider API key" type="password" autoComplete="off" value={draft.apiKey} onChange={v => setDraft({...draft,apiKey:v.slice(0,8192)})} />
      <Selector label="Provider environment variable" value={draft.env} options={names} onChange={v => setDraft({...draft,env:v})} />
      {problem && <InlineMessage>{problem}</InlineMessage>}
      <Text type="supporting" color="secondary">Stored in Keychain · Shared with launched agents.</Text>
      <HStack gap={2} hAlign="end"><Button label="Cancel" onClick={() => {setAdding(false);setDraft(BLANK);setProblem('')}} /><Button label="Save provider" variant="primary" onClick={() => void add()} /></HStack>
    </VStack>}
  </VStack>
}
