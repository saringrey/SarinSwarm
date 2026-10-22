import type { SwarmRun } from '../../shared/bridge'

export function mergeRunHistory(previous: SwarmRun[], updates: SwarmRun[]): SwarmRun[] {
  return [...new Map([...previous,...updates].map(run => [run.id,run])).values()]
    .sort((a,b) => b.startedAt-a.startedAt).slice(0,20)
}

export function searchRunHistory(runs: SwarmRun[], query: string): SwarmRun[] {
  const text = query.trim().toLowerCase()
  if (!text) return runs
  return runs.filter(run => [run.prompt,run.summary,run.error,...(run.result?.files ?? []),...(run.result?.evidence ?? []),...run.tasks.flatMap(task => [task.title,task.error,task.output,...(task.result?.files ?? []),...(task.result?.evidence ?? []),...(task.result?.tests ?? []),...(task.result?.limitations ?? []),...(task.result?.remainingWork ?? [])])].some(value => value?.toLowerCase().includes(text)))
}
