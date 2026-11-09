import { useCallback, useEffect, useState, type DependencyList } from 'react'
import { CheckboxInput, Dialog, Heading, HStack, List, ListItem, NumberInput, Selector, SideNav, SideNavItem, StackItem, StatusDot, Switch, Text, VStack } from '@astryxdesign/core'
import type { ChangeReviewReport, ReviewAction } from '../../main/change-review'
import type { ConnectionResult } from '../../main/provider-diagnostics'
import type { SwarmBridge, SwarmRun, NativeWindow } from '../../shared/bridge'
import { useAutomation } from '../lib/automation'
import { connectedProviders } from '../lib/providers'
import Button from './ui/code-button'
import DialogHeader from './ui/dialog-header'
import SwarmStats from './SwarmStats'
import { InlineMessage, Skeleton } from './ui/feedback'

export type WorkspaceToolsSection = 'Resources' | 'Recovery' | 'Changes' | 'Connections' | 'Stats'
export interface WorkspaceToolsProps { initialSection: WorkspaceToolsSection; onClose(): void; onSettings(section: string): void }
export const toolSections: WorkspaceToolsSection[] = ['Resources', 'Stats', 'Recovery', 'Changes', 'Connections']
const rowBorder = { borderBlockEnd: 'var(--border-width) solid var(--color-border)' }
const money = (value: number | null): string => value === null ? 'Not reported' : new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 4 }).format(value)
const timestamp = (value: number): string => new Date(value).toLocaleString()
const message = (error: unknown): string => error instanceof Error ? error.message : String(error)

function useLoad<T>(load: () => Promise<T>, dependencies: DependencyList = []) {
  const [data, setData] = useState<T | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(''), [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion(value => value+1), [])
  useEffect(() => {
    let alive = true
    setLoading(true); setError('')
    void Promise.resolve().then(load).then(value => { if (alive) setData(value) }).catch(error => { if (alive) setError(message(error)) }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [version, ...dependencies])
  return { data, setData, loading, error, reload }
}
function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  async function perform(action: () => Promise<string | void>): Promise<void> {
    setBusy(true); setError(''); setNotice('')
    try { const result = await action(); if (result) setNotice(result) } catch (error) { setError(message(error)) } finally { setBusy(false) }
  }
  return { busy, error, notice, perform }
}
function Feedback({ error, notice, loading }: { error?: string; notice?: string; loading?: boolean }) {
  return <>{loading && <Skeleton label="Loading" lines={2} />}{error && <InlineMessage>{error}</InlineMessage>}{notice && <InlineMessage tone="success">{notice}</InlineMessage>}</>
}

function Resources({ api }: { api: SwarmBridge }) {
  const load = useLoad(() => api.runtime.snapshot()), action = useAction()
  const [cap, setCap] = useState(8), [budgetEnabled, setBudgetEnabled] = useState(false), [budget, setBudget] = useState(10)
  useEffect(() => { if (load.data) { setCap(load.data.limits.maxConcurrentAgents); setBudgetEnabled(load.data.limits.spendingLimitUsd !== null); setBudget(load.data.limits.spendingLimitUsd ?? 10) } }, [load.data])
  const sample = load.data?.resources
  return <VStack gap={4}>
    <HStack hAlign="between" gap={3}><Heading level={3}>Resource usage</Heading><Button label="Refresh resources" variant="ghost" isLoading={load.loading} isDisabled={action.busy} onClick={load.reload} /></HStack>
    <Feedback loading={load.loading} error={load.error || action.error || load.data?.configurationError} notice={action.notice} />
    {load.data && <>
      <List hasDividers edgeCompensation="inline">
        <ListItem label="Active agents" endContent={<Text type="code">{load.data.activeAgents}</Text>} />
        <ListItem label="Queued agents" endContent={<Text type="code">{load.data.queuedAgents}</Text>} />
        <ListItem label="CPU" description={sample?.scope ?? 'Resource sample unavailable.'} endContent={<Text type="code">{sample?.cpuPercent === null || sample?.cpuPercent === undefined ? 'Not reported' : `${sample.cpuPercent.toFixed(1)}%`}</Text>} />
        <ListItem label="Memory" endContent={<Text type="code">{sample?.memoryBytes === null || sample?.memoryBytes === undefined ? 'Not reported' : `${(sample.memoryBytes/1024/1024).toFixed(0)} MB`}</Text>} />
      </List>
      {sample && <Text type="supporting" color="secondary">Measured {timestamp(sample.measuredAt)}. Refresh for a current sample.</Text>}
      <Heading level={3}>Execution limits</Heading>
      <NumberInput label="Maximum concurrent run workers" description="Further run tasks wait in the queue. Interactive terminal panes remain available." value={cap} min={1} max={8} isIntegerOnly hasNumberSteppers isDisabled={action.busy} onChange={setCap} />
      <Switch label="Set a reported-spending limit" value={budgetEnabled} isDisabled={action.busy} onChange={setBudgetEnabled} />
      {budgetEnabled && <NumberInput label="Spending limit" description="Applies only when providers report actual cumulative cost." value={budget} min={0.01} step={1} units="USD" isDisabled={action.busy} onChange={setBudget} />}
      <Button label="Save execution limits" isLoading={action.busy} isDisabled={load.loading} onClick={() => void action.perform(async () => { load.setData(await api.runtime.setLimits({ maxConcurrentAgents: cap, spendingLimitUsd: budgetEnabled ? budget : null })); return 'Execution limits saved.' })} />
      <Heading level={3}>Spending</Heading>
      <List hasDividers edgeCompensation="inline"><ListItem label="Reported cost" endContent={<Text type="code">{money(load.data.spending.reportedUsd)}</Text>} /><ListItem label="Estimated cost" description="Estimates are separate from provider reports." endContent={<Text type="code">{money(load.data.spending.estimatedUsd)}</Text>} /><ListItem label="Reporting coverage" endContent={<Text>{load.data.spending.coverage === 'unavailable' ? 'Unavailable' : 'Partial'}</Text>} /></List>
      <Text role={load.data.spending.limitReached ? 'alert' : undefined} color="secondary">{load.data.spending.explanation}</Text>
      {load.data.spending.limitReached && <Text role="alert">The reported-spending limit has been reached. Review costs before permitting more work.</Text>}
      {load.data.spending.updatedAt && <Text type="supporting" color="secondary">Usage last reported {timestamp(load.data.spending.updatedAt)}.</Text>}
    </>}
  </VStack>
}

function Recovery({ api }: { api: SwarmBridge }) {
  const load = useLoad(() => api.runs.recovery()), action = useAction()
  const [windows, setWindows] = useState<NativeWindow[]>([]), [replacements, setReplacements] = useState<Record<string,number>>({})
  const [selected, setSelected] = useState<Record<string, string[]>>({}), [confirmation, setConfirmation] = useState<{ id: string; action: 'resume' | 'discard' } | null>(null)
  return <VStack gap={4}>
    <HStack hAlign="between" gap={3}><Heading level={3}>Interrupted runs</Heading><Button label="Refresh interrupted runs" variant="ghost" isLoading={load.loading} isDisabled={action.busy} onClick={() => { setConfirmation(null); load.reload() }} /></HStack>
    <Text color="secondary">Review saved briefs, completed evidence, and unfinished tasks. Agents restart only after an explicit choice.</Text>
    <Feedback loading={load.loading} error={load.error || action.error} notice={action.notice} />
    {!load.loading && load.data?.length === 0 && <Text>No interrupted runs need a recovery decision.</Text>}
    {load.data?.map(entry => {
      const taskIds = (selected[entry.id] ?? []).filter(id => entry.resumableTaskIds.includes(id))
      const blocked = !!entry.reason || entry.state !== 'pending' || !!entry.liveProcessIds.length || entry.processIds === null || !entry.request
      const confirmed = confirmation?.id === entry.id ? confirmation.action : null
      const nativeTargets = entry.run.targets.filter(target => target.windowId && entry.run.tasks.some(task => task.targetId === target.id && taskIds.includes(task.id)))
      const missingWindow = nativeTargets.some(target => !windows.some(window => window.windowId === replacements[`${entry.id}:${target.id}`]))
      return <VStack key={entry.id} gap={3} paddingBlock={4} style={rowBorder}>
        <Heading level={4}>{entry.run.prompt}</Heading><Text type="supporting" color="secondary">Interrupted {timestamp(entry.interruptedAt)} · {entry.run.tasks.filter(task => task.status === 'completed').length} completed tasks retained</Text>
        {entry.reason && <Text role="alert">{entry.reason}</Text>}
        {!!entry.liveProcessIds.length && <Text role="alert">Live saved processes: {entry.liveProcessIds.join(', ')}. Inspect or stop them before resuming.</Text>}
        <List hasDividers density="compact" edgeCompensation="inline">{entry.run.tasks.map(task => <ListItem key={task.id} label={<CheckboxInput label={task.title} value={taskIds.includes(task.id)} isDisabled={blocked || action.busy || !entry.resumableTaskIds.includes(task.id)} disabledMessage={task.status === 'completed' ? 'This completed task is retained and will not be replayed.' : blocked ? 'Resolve the recovery restriction above before resuming.' : undefined} onChange={checked => { setConfirmation(null); setSelected(previous => ({ ...previous, [entry.id]: checked ? [...(previous[entry.id] ?? []), task.id] : (previous[entry.id] ?? []).filter(id => id !== task.id) })) }} />} description={<VStack gap={1}><Text type="supporting" color="secondary">{task.role} · {task.status}{task.error ? ` · ${task.error}` : ''}</Text>{task.result?.evidence.map((evidence, index) => <Text key={index} type="supporting">{evidence}</Text>)}{task.result?.tests.map((test, index) => <Text key={index} type="code">{test}</Text>)}</VStack>} />)}</List>
        {!!nativeTargets.length && <VStack gap={2}>
          <Text type="supporting" color="secondary">Reconnect desktop tasks to a current window before resuming.</Text>
          <Button label="Refresh recovery windows" variant="ghost" isDisabled={action.busy} onClick={() => void action.perform(async () => {setWindows(await api.native.windows())})} />
          {nativeTargets.map(target => <Selector key={target.id} label={`Reconnect ${target.name}`} value={String(replacements[`${entry.id}:${target.id}`] ?? '')} options={[{value:'',label:'Choose a current window'},...windows.map(window => ({value:String(window.windowId),label:`${window.appName}: ${window.title}`}))]} onChange={value => {setConfirmation(null);setReplacements(previous => ({...previous,[`${entry.id}:${target.id}`]:Number(value)}))}} />)}
        </VStack>}
        {<HStack gap={2} wrap="wrap"><Button label={`Resume ${taskIds.length} selected tasks`} isDisabled={blocked || missingWindow || !taskIds.length || action.busy || load.loading} onClick={() => setConfirmation({ id: entry.id, action: 'resume' })} /><Button label="Dismiss recovery" variant="ghost" isDisabled={action.busy || load.loading} onClick={() => setConfirmation({ id: entry.id, action: 'discard' })} /></HStack>}
        {confirmed && <VStack gap={2} role="group" aria-label="Confirm recovery choice" padding={3} style={{ background: 'var(--color-background-muted)', borderRadius: 'var(--radius-container)' }}><Text>{confirmed === 'resume' ? `Start a new run with these ${taskIds.length} unfinished tasks? Inspect the project first: interrupted agents may already have made partial changes. Saved completed-task evidence is retained.` : 'Dismiss this recovery prompt? Saved history and project files remain. This does not terminate any running processes.'}</Text><HStack gap={2} wrap="wrap"><Button label={confirmed === 'resume' ? 'Confirm resume selected tasks' : 'Confirm dismiss recovery'} isLoading={action.busy} isDisabled={confirmed === 'resume' && (blocked || missingWindow || !taskIds.length)} onClick={() => void action.perform(async () => { if (confirmed === 'resume') { const id = await api.runs.recover(entry.id, taskIds, nativeTargets.map(target => ({...target,windowId:replacements[`${entry.id}:${target.id}`]}))); setConfirmation(null); load.reload(); return `Recovery started as run ${id}.` } await api.runs.discardRecovery(entry.id); setConfirmation(null); load.reload(); return 'Recovery prompt dismissed; history retained.' })} /><Button label="Cancel recovery choice" variant="ghost" isDisabled={action.busy} onClick={() => setConfirmation(null)} /></HStack></VStack>}
      </VStack>
    })}
  </VStack>
}

function ReviewContents({ report, api, onChange, onRefresh, loading }: { report: ChangeReviewReport; api: SwarmBridge; onChange(report: ChangeReviewReport): void; onRefresh(): void; loading: boolean }) {
  const [selected, setSelected] = useState<string[]>([]), [confirmRollback, setConfirmRollback] = useState(false)
  const action = useAction(), selection = report.files.filter(file => selected.includes(file.path))
  useEffect(() => { setSelected([]); setConfirmRollback(false) }, [report.runId, report.revision])
  const canRollback = selection.length > 0 && selection.every(file => file.canRollback)
  async function apply(mode: ReviewAction['action']): Promise<string> {
    onChange(await api.changes.apply({ runId: report.runId, cwd: report.cwd, revision: report.revision, paths: selected, action: mode }))
    setSelected([]); setConfirmRollback(false)
    return mode === 'accept' ? 'Selected changes staged. No commit was created.' : 'Selected files restored to their pre-run contents and index state.'
  }
  return <VStack gap={4}>
    <Text type="code" color="secondary" style={{ overflowWrap: 'anywhere' }}>{report.cwd}</Text>
    {report.limitations.map((limitation, index) => <Text key={index} type="supporting" color="secondary">{limitation}</Text>)}
    {!report.baselineAt && <Text role="alert">This run has no pre-run baseline. Its changes cannot be attributed or rolled back safely. Start a new run to capture a baseline.</Text>}
    <Feedback error={action.error} notice={action.notice} />
    {report.baselineAt && <HStack gap={2} wrap="wrap"><Button label={`Stage ${selected.length} selected changes`} isDisabled={!selected.length || action.busy || loading} isLoading={action.busy} onClick={() => void action.perform(() => apply('accept'))} /><Button label="Roll back selected files" variant="ghost" isDisabled={!canRollback || action.busy || loading} onClick={() => setConfirmRollback(true)} /><Button label="Refresh review" variant="ghost" isDisabled={action.busy || loading} onClick={() => { setConfirmRollback(false); onRefresh() }} /></HStack>}
    {confirmRollback && <VStack gap={2} role="group" aria-label="Confirm file rollback" padding={3} style={{ background: 'var(--color-background-muted)', borderRadius: 'var(--radius-container)' }}><Text>Restore {selected.length} selected whole files and their Git index entries to the pre-run snapshot? This removes every later change within those selected files, including edits made by a person during the run. Changes made after this review cause the operation to be rejected.</Text><HStack gap={2} wrap="wrap"><Button label="Confirm whole-file rollback" isDisabled={!canRollback || loading} isLoading={action.busy} onClick={() => void action.perform(() => apply('rollback'))} /><Button label="Cancel rollback" variant="ghost" isDisabled={action.busy} onClick={() => setConfirmRollback(false)} /></HStack></VStack>}
    {!report.files.length && <Text>No changes since this run’s baseline.</Text>}
    {report.baselineAt && report.files.map(file => <VStack key={file.path} gap={2} paddingBlock={3} style={rowBorder}>
      <HStack gap={3} hAlign="between" wrap="wrap"><CheckboxInput label={file.path} value={selected.includes(file.path)} isDisabled={action.busy || loading} onChange={checked => { setConfirmRollback(false); setSelected(previous => checked ? [...previous, file.path] : previous.filter(path => path !== file.path)) }} /><HStack gap={2}><StatusDot variant={file.overlap ? 'warning' : 'neutral'} label={file.overlap ? 'Overlapping task ownership' : file.status} /><Text type="supporting">{file.overlap ? 'Overlapping edits' : file.status}</Text></HStack></HStack>
      <Text type="supporting" color="secondary">Reported by {file.taskIds.length ? file.taskIds.map(id => report.tasks.find(task => task.id === id)?.title ?? id).join(', ') : 'no task'}</Text>
      {file.limitation && <Text type="supporting" color="secondary">{file.limitation}</Text>}
      <Text type="code" tabIndex={0} aria-label={`Diff for ${file.path}`} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: 0, padding: 'var(--spacing-3)', background: 'var(--color-background-muted)', borderRadius: 'var(--radius-element)', maxHeight: 'var(--swarm-settings-height)', overflow: 'auto' }}>{file.diff || 'No textual difference; inspect file metadata.'}</Text>
    </VStack>)}
    <Heading level={3}>Task evidence</Heading>
    {!report.tasks.length && <Text color="secondary">No task reports were saved.</Text>}
    <List hasDividers edgeCompensation="inline">{report.tasks.map(task => <ListItem key={task.id} label={task.title} description={<VStack gap={1}><Text type="supporting" color="secondary">Agent {task.targetId} · agent-reported evidence</Text>{!task.tests.length && !task.evidence.length && <Text type="supporting" color="secondary">No checks or supporting evidence reported.</Text>}{task.tests.map((test, index) => <Text key={`test-${index}`} type="code">{test}</Text>)}{task.evidence.map((evidence, index) => <Text key={`evidence-${index}`} type="supporting">{evidence}</Text>)}{task.limitations.map((limitation, index) => <Text key={`limit-${index}`} type="supporting" color="secondary">{limitation}</Text>)}</VStack>} />)}</List>
  </VStack>
}

function Changes({ api }: { api: SwarmBridge }) {
  const history = useLoad(() => api.runs.history()), [runId, setRunId] = useState('')
  const selectedId = runId || history.data?.[0]?.id || ''
  const review = useLoad<ChangeReviewReport | null>(() => selectedId ? api.changes.capture(selectedId) : Promise.resolve(null), [selectedId])
  return <VStack gap={4}>
    <HStack hAlign="between" gap={3}><Heading level={3}>Agent change review</Heading><Button label="Refresh runs and changes" variant="ghost" isLoading={history.loading || review.loading} onClick={() => { history.reload(); review.reload() }} /></HStack>
    <Feedback loading={history.loading || review.loading} error={history.error || review.error} />
    {!!history.data?.length && <Selector label="Run to review" value={selectedId} options={history.data.map((run: SwarmRun) => ({ value: run.id, label: `${run.status} · ${run.prompt.slice(0, 120)}` }))} onChange={setRunId} />}
    {!history.loading && history.data?.length === 0 && <Text>Start a run to collect a baseline, changed files, and task evidence.</Text>}
    {review.error && <Text color="secondary">The saved brief and task evidence remain in run history. A review baseline can be unavailable when the project exceeds the capture limits or contains unsafe paths.</Text>}
    {review.data && review.data.runId === selectedId && !review.error && <ReviewContents report={review.data} api={api} onChange={review.setData} onRefresh={review.reload} loading={review.loading} />}
  </VStack>
}

function Connections({ api, onSettings }: { api: SwarmBridge; onSettings(section: string): void }) {
  const automation = useAutomation()
  const providerIds = connectedProviders()
  const load = useLoad(() => api.providers.diagnostics({command:automation.coordinator,model:automation.model,providerIds}),[automation.coordinator,automation.model,JSON.stringify(providerIds)]), action = useAction()
  const [results, setResults] = useState<Record<string, ConnectionResult>>({})
  return <VStack gap={4}>
    <HStack hAlign="between" gap={3} wrap="wrap"><Heading level={3}>Provider diagnostics</Heading><HStack gap={2} wrap="wrap"><Button label="Repair connections in Settings" variant="ghost" onClick={() => onSettings('Connections')} /><Button label="Refresh diagnostics" variant="ghost" isLoading={load.loading} isDisabled={action.busy} onClick={() => { setResults({}); load.reload() }} /></HStack></HStack>
    <Text color="secondary">Discovery finds local configuration. Test a provider to check its current model catalog without generating content. CLI-only tests do not prove live authentication.</Text>
    <Feedback loading={load.loading} error={load.error || action.error} notice={action.notice} />
    {!load.loading && load.data?.length === 0 && <Text>No configuration issues were reported. Refresh after changing a provider or harness.</Text>}
    <List hasDividers edgeCompensation="inline">{load.data?.map(diagnostic => {
      const result = results[diagnostic.id]
      return <ListItem key={diagnostic.id} label={<HStack gap={2}><StatusDot variant={diagnostic.severity === 'error' ? 'error' : diagnostic.severity === 'warning' ? 'warning' : 'neutral'} label={diagnostic.severity} /><Text weight="medium">{diagnostic.title}</Text></HStack>} description={<VStack gap={2}><Text type="supporting" color="secondary">{diagnostic.detail}</Text><Text type="supporting">{diagnostic.fix}</Text>{diagnostic.testable && <Button label={`Test ${diagnostic.providerId ?? diagnostic.command ?? 'connection'}`} isDisabled={action.busy || load.loading} onClick={() => void action.perform(async () => { const response = await api.providers.testConnection({ ...(diagnostic.providerId ? { providerId: diagnostic.providerId } : { command: diagnostic.command }) }); setResults(previous => ({ ...previous, [diagnostic.id]: response })) })} />}{result && <VStack gap={1} role="status"><Text weight="medium">{result.status === 'connected' ? 'Connected' : result.status === 'unverified' ? 'Access unverified' : 'Connection failed'} · {timestamp(result.checkedAt)}</Text><Text type="supporting">{result.summary}</Text>{!!result.models.length && <Text type="supporting" color="secondary">{result.models.length} model identifiers reported.</Text>}</VStack>}</VStack>} />
    })}</List>
  </VStack>
}

/** One tool's contents, for embedding in the right sidebar. */
export function ToolSection({ section, onSettings }: { section: WorkspaceToolsSection; onSettings(section: string): void }) {
  const api = window.swarm
  if (!api || !api.runtime || !api.changes) return <Text>Open the current desktop app to use workspace tools.</Text>
  return section === 'Resources' ? <Resources api={api} /> : section === 'Stats' ? <SwarmStats api={api} /> : section === 'Recovery' ? <Recovery api={api} /> : section === 'Changes' ? <Changes api={api} /> : <Connections api={api} onSettings={onSettings} />
}

export default function WorkspaceTools({ initialSection, onClose, onSettings }: WorkspaceToolsProps) {
  const [section, setSection] = useState(initialSection)
  useEffect(() => { setSection(initialSection) }, [initialSection])
  const api = window.swarm
  return <Dialog data-spring-dialog data-workspace-tools isOpen onOpenChange={open => { if (!open) onClose() }} width={1000} maxHeight="90dvh" padding={0} aria-label="Workspace tools">
    <HStack height="var(--swarm-settings-height)" vAlign="stretch">
      <SideNav aria-label="Workspace tools sections" style={{ width: 'var(--swarm-rail)', flexShrink: 0, background: 'var(--color-background-surface)', borderRight: 'var(--border-width) solid var(--color-border)' }} header={<VStack padding={4}><Text weight="semibold">Workspace tools</Text></VStack>}>{toolSections.map(name => <SideNavItem key={name} label={name} isSelected={section === name} onClick={() => setSection(name)} />)}</SideNav>
      <VStack style={{ flex: 1, minWidth: 0 }}><DialogHeader title={section} closeLabel="Close workspace tools" onClose={onClose} /><StackItem size="fill" isScrollable><VStack paddingInline={5} paddingBlockEnd={5} gap={4}>
        {!api || !api.runtime || !api.changes ? <Text>Open the current desktop app to use workspace tools.</Text> : section === 'Resources' ? <Resources api={api} /> : section === 'Stats' ? <SwarmStats api={api} /> : section === 'Recovery' ? <Recovery api={api} /> : section === 'Changes' ? <Changes api={api} /> : <Connections api={api} onSettings={name => { onClose(); onSettings(name) }} />}
      </VStack></StackItem></VStack>
    </HStack>
  </Dialog>
}
