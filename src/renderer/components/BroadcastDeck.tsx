import { useEffect, useState } from 'react'
import { Icons } from '../lib/icons'
const {Send} = Icons
import { HStack, StackItem, Text, TextInput, Selector, Switch, Button } from '@astryxdesign/core'
import { isRunning, runtimeLabel, sessions, stateLabel, useSessions } from '../lib/sessions'
import { useWorkspace } from '../lib/workspace'

const UNSAFE = /[\r\n\x00-\x08\x0b-\x1f\x7f]/

/** True while the deck holds the only prompt worth sending. */
function deckWants(event: KeyboardEvent): boolean {
  return event.key === 'Enter' && (event.metaKey || event.ctrlKey)
}

export default function BroadcastDeck() {
  const live = useSessions().filter(isRunning)
  const [every, setEvery] = useState(true)
  const [submit, setSubmit] = useState(true)
  const [target, setTarget] = useState('focused')
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const { notify } = useWorkspace()

  async function send(): Promise<void> {
    if (busy) return
    const text = prompt.trim()
    if (!text) return
    if (!window.swarm || !live.length) { notify('Start a session before sending a prompt.'); return }
    if (text.length > 32000 || UNSAFE.test(text)) { notify('Prompts must be a single line without terminal control characters.'); return }
    const targetId = target === 'focused' ? sessions.focused() ?? live[0].id : target
    const recipients = every ? live : live.filter(item => item.id === targetId)
    if (!recipients.length) { notify('The selected session is no longer running. Choose another target.'); return }
    setBusy(true)
    const results = await Promise.allSettled(recipients.map(item => window.swarm!.pty.write({ id: item.id, data: submit ? `${text}\r` : text })))
    setBusy(false)
    const delivered = results.filter(result => result.status === 'fulfilled').length
    results.forEach((result, index) => { if (result.status === 'fulfilled') sessions.update(recipients[index].id, { lastPrompt: text, lastSentAt: Date.now() }) })
    notify(`${submit ? 'Sent' : 'Pasted'} to ${delivered} of ${recipients.length} session${recipients.length === 1 ? '' : 's'}${delivered < recipients.length ? ` · ${recipients.length - delivered} unavailable` : ''}.`)
    if (delivered === recipients.length) setPrompt('')
  }

  /* The deck is the one place a prompt can be written, so it takes the one
     shortcut that means "send what I typed". It is bound here rather than in
     the cockpit so the deck stays the only owner of its own key handling. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!deckWants(event)) return
      event.preventDefault()
      void send()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  return <HStack as="section" aria-label="Message agents" padding={3} gap={3} wrap="wrap" style={{ borderTop: 'var(--border-width) solid var(--color-border)', background: 'var(--color-background-surface)' }}>
    <Switch label="Send to all agents" value={every} onChange={setEvery} size="sm" />
    <Text type="supporting" color="secondary">{every ? `${live.length} agents` : '1 agent'}</Text>
    <StackItem size="fill"><TextInput label="Message" isLabelHidden value={prompt} onChange={v => setPrompt(v.slice(0,32000))} onEnter={() => void send()} placeholder={every ? 'Write a message…' : `Message ${runtimeLabel(live.find(item => item.id === target)?.preset ?? live[0]?.preset ?? 'zsh')}…`} /></StackItem>
    {!every && <Selector label="Send to" isLabelHidden width={140} value={target} options={[{value:'focused',label:'Focused'},...live.map(item => ({ value:item.id,label:`${item.name} · ${stateLabel(item.state,item.exitCode)}` }))]} onChange={setTarget} />}
    <Switch label="Send Enter" value={submit} onChange={setSubmit} size="sm" />
    <Button label={submit ? 'Send' : 'Paste'} icon={<Send />} variant="primary" isDisabled={!prompt.trim() || !live.length} isLoading={busy} onClick={() => void send()} />
  </HStack>
}
