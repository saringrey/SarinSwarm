import type { IDockviewPanelProps } from 'dockview-react'
import { useEffect, useState } from 'react'
import { Collapsible, HStack, List, ListItem, Selector, StackItem, StatusDot, Text, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import IconButton from './ui/animated-icon-button'
import { Icons } from '../lib/icons'
const {Workflow, X} = Icons
import { ensureRun, selectRunTask, useRun, useRunHistory } from '../lib/automation'
import { useWorkspace } from '../lib/workspace'
import type { RunTask, SwarmRun, TaskResult } from '../../shared/bridge'
import { InlineMessage } from './ui/feedback'
export interface WorkflowParams { runId: string; taskId: string; title: string }
export default function WorkflowPane({api,params}: IDockviewPanelProps<WorkflowParams>) {
  const history = useRunHistory()
  const run = history.find(item => item.id === params.runId)
  useEffect(() => { if (!run && params.runId) void ensureRun(params.runId) }, [run, params.runId])
  const task = run?.tasks.find(item => item.id === params.taskId)
  const select = () => selectRunTask(params.runId,params.taskId)
  return <VStack height="100%" aria-label={`${params.title} assignment`} onPointerDownCapture={select} onFocusCapture={select}>
    <HStack padding={2} gap={2} data-pane-drag={api.id} style={{cursor:'grab',borderBottom:'var(--border-width) solid var(--color-border)'}}><Workflow /><Text weight="medium">{params.title}</Text><StackItem size="fill" /><StatusDot variant={task?.status === 'failed' ? 'error':task?.status === 'completed' ? 'success':'neutral'} label={task?.status ?? 'Unavailable'} /><Text type="supporting">{task?.status ?? 'Unavailable'}</Text><IconButton label={`Close ${params.title}`} icon={<X />} variant="ghost" onClick={() => void api.close()} /></HStack>
    <StackItem size="fill" isScrollable><VStack padding={3} gap={3}>{run && task ? <TaskDetails key={`${run.id}:${task.id}`} run={run} task={task} />:<Text color="secondary">This task is outside the retained run history.</Text>}</VStack></StackItem>
  </VStack>
}

export function TaskDetails({run,task,onInspectTask}: {run: SwarmRun;task: RunTask;onInspectTask?(runId: string,taskId: string): void}) {
  const current = useRun(), {notify} = useWorkspace()
  const [logs,setLogs] = useState(false), [busy,setBusy] = useState(false)
  const [targetId,setTargetId] = useState(task.targetId)
  useEffect(() => setTargetId(task.targetId),[task.targetId])
  const owner = run.targets.find(item => item.id === task.targetId)
  const resources = task.resourceKeys?.length ? task.resourceKeys:task.resources ?? []
  const controllable = current?.id === run.id && !!window.swarm
  const reassignable = controllable && ['queued','failed','cancelled'].includes(task.status)
  const compatibleTargets = run.targets.filter(target => (target.windowId !== undefined) === (owner?.windowId !== undefined))
  function inspect(id: string): void {
    selectRunTask(run.id,id)
    if (onInspectTask) onInspectTask(run.id,id)
    else window.dispatchEvent(new CustomEvent('swarm:inspect-task',{detail:{runId:run.id,taskId:id}}))
  }
  async function control(action: 'pause'|'resume'|'retry'|'reassign'): Promise<void> {
    if (!window.swarm || busy) return
    setBusy(true)
    try {
      if (action === 'reassign') await window.swarm.runs.reassign(run.id,task.id,targetId)
      else await window.swarm.runs[action](run.id,task.id)
    } catch(error) {notify(String(error),'error')} finally {setBusy(false)}
  }
  return <VStack gap={3} aria-label="Task context" data-inspected-task={task.id}>
    <Text weight="semibold">{task.title}</Text>
    <HStack gap={2} wrap="wrap"><StatusDot variant={task.status === 'failed' ? 'error':task.status === 'completed' ? 'success':task.status === 'paused' ? 'warning':'neutral'} label={task.status} /><Text type="supporting">{task.role} · {task.attempts} attempts</Text></HStack>
    <Text type="supporting">Assigned to {owner?.name ?? task.targetId}{owner?.windowId !== undefined ? ` · native window ${owner.windowId}`:''}</Text>
    <Text style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{task.prompt}</Text>
    {task.startedAt && <Text type="supporting">Started {new Date(task.startedAt).toLocaleString()}{task.endedAt ? ` · ended ${new Date(task.endedAt).toLocaleString()} · ${Math.max(0,Math.round((task.endedAt-task.startedAt)/1000))}s`:''}</Text>}
    {task.error && <InlineMessage>{task.error}</InlineMessage>}
    {task.status === 'running' && <Text type="code" aria-label="Latest task activity" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{task.output.trim().slice(-1600) || 'Waiting for agent output…'}</Text>}
    {controllable && <HStack gap={2} wrap="wrap">{['running','paused'].includes(task.status) && <Button label={task.status === 'paused' ? 'Resume task':'Pause task'} size="sm" isDisabled={busy} onClick={() => void control(task.status === 'paused' ? 'resume':'pause')} />}{['failed','cancelled'].includes(task.status) && <Button label="Retry task" size="sm" isDisabled={busy} onClick={() => void control('retry')} />}</HStack>}
    {reassignable && compatibleTargets.length > 1 && <HStack gap={2} vAlign="end"><StackItem size="fill"><Selector label="Reassign task to" size="sm" options={compatibleTargets.map(target => ({value:target.id,label:target.name}))} value={targetId} onChange={setTargetId} isDisabled={busy} /></StackItem><Button label="Reassign" size="sm" isDisabled={busy || targetId === task.targetId} onClick={() => void control('reassign')} /></HStack>}
    {task.result ? <RecordedResult result={task.result} label="Structured task result" />:<Text type="supporting" color="secondary">Verification not reported.</Text>}
    {task.dependsOn.length > 0 && <Collapsible trigger={`Dependencies · ${task.dependsOn.length}`} defaultIsOpen={false}><VStack gap={1} paddingBlockStart={1}>{task.dependsOn.map(id => {const dependency = run.tasks.find(item => item.id === id);return <Button key={id} label={`${dependency?.title ?? id} · ${dependency?.status ?? 'unavailable'}`} variant="ghost" size="sm" isDisabled={!dependency} onClick={() => inspect(id)} />})}</VStack></Collapsible>}
    {!!resources.length && <Collapsible trigger={`Resources · ${task.ownsResources === true ? 'held':task.ownsResources === false ? 'not held':'ownership not reported'}`} defaultIsOpen={false}><VStack gap={1} paddingBlockStart={1}>{resources.map(resource => <Text key={resource} type="code" style={{overflowWrap:'anywhere'}}>{resource}</Text>)}</VStack></Collapsible>}
    {!!task.attemptsHistory?.length && <Collapsible trigger="Attempt history" defaultIsOpen={false}><VStack gap={1} paddingBlockStart={1}>{task.attemptsHistory.map(attempt => <Text key={attempt.attempt} type="supporting">Attempt {attempt.attempt} · {run.targets.find(target => target.id === attempt.targetId)?.name ?? attempt.targetId} · {new Date(attempt.startedAt).toLocaleTimeString()} · {attempt.error ?? attempt.outcome ?? 'running'}</Text>)}</VStack></Collapsible>}
    <Collapsible trigger="Execution timeline" defaultIsOpen={false}><VStack paddingBlockStart={1}><ExecutionTimeline run={run} taskId={task.id} /></VStack></Collapsible>
    <Button label={logs ? 'Hide raw output':'Show raw output'} size="sm" variant="ghost" aria-expanded={logs} onClick={() => setLogs(!logs)} />
    {logs && <Text type="code" aria-label="Task raw output" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{task.output || 'No output was reported.'}</Text>}
  </VStack>
}

export function RecordedResult({result,label}: {result: TaskResult;label: string}) {
  return <VStack gap={2} aria-label={label}><Text type="label">Result · {result.outcome}</Text>{(['files','evidence','tests','limitations','remainingWork'] as const).map(field => !!result[field].length && <VStack key={field} gap={1}><Text weight="medium">{field === 'remainingWork' ? 'Remaining work':field[0].toUpperCase()+field.slice(1)}</Text>{result[field].map((value,index) => <Text key={index} type="supporting" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{value}</Text>)}</VStack>)}</VStack>
}

export function ExecutionTimeline({run,taskId}: {run: SwarmRun;taskId?: string}) {
  const [eventType,setEventType] = useState('all'), [eventCount,setEventCount] = useState(100)
  const events = (run.events ?? []).filter(event => (!taskId || !event.taskId || event.taskId === taskId) && (eventType === 'all' || event.type === eventType))
  return <VStack gap={2} aria-label={taskId ? 'Task execution timeline':'Workflow execution timeline'}>
    <HStack gap={2} vAlign="center"><Text type="label">Timeline</Text><StackItem size="fill" /><Selector label="Filter timeline" isLabelHidden size="sm" variant="ghost" value={eventType} onChange={setEventType} options={['all','state','ownership','retry','error'].map(type => ({value:type,label:type === 'all' ? 'All events':type}))} /></HStack>
    {events.length > eventCount && <Button label="Show earlier events" size="sm" variant="ghost" onClick={() => setEventCount(eventCount+100)} />}
    <List density="compact" hasDividers>{events.slice(-eventCount).map((event,index) => <ListItem key={`${event.at}:${index}`} label={event.message} description={`${new Date(event.at).toLocaleTimeString()} · ${event.type}`} />)}</List>
    {!events.length && <Text type="supporting" color="secondary">No recorded events in this view.</Text>}
  </VStack>
}
