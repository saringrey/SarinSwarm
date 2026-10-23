import type { SwarmRun } from '../../shared/bridge'

export interface SwarmStats {
  runs: number
  tasksDone: number
  averageTaskMs: number | null
  perDay: { day: string; label: string; runs: number }[]
  runtimes: { name: string; tasks: number }[]
}

const dayKey = (time: number) => { const d = new Date(time); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Runs per day over the last `days`, the busiest runtimes, and how long a finished task takes on average. */
export function swarmStats(history: SwarmRun[], now = Date.now(), days = 14): SwarmStats {
  const since = new Date(now); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1))
  const recent = history.filter(run => run.startedAt >= since.getTime())
  const perDay = Array.from({ length: days }, (_, i) => {
    const date = new Date(since); date.setDate(since.getDate() + i)
    const key = dayKey(date.getTime())
    return { day: key, label: date.toLocaleDateString([], { month: 'short', day: 'numeric' }), runs: recent.filter(run => dayKey(run.startedAt) === key).length }
  })
  const done = recent.flatMap(run => run.tasks.filter(task => task.status === 'completed').map(task => ({ task, run })))
  const timed = done.filter(({ task }) => task.startedAt && task.endedAt && task.endedAt > task.startedAt)
  const counts = new Map<string, number>()
  for (const { task, run } of done) {
    const target = run.targets.find(item => item.id === task.targetId)
    const name = target?.harness || target?.name || 'Unknown'
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return {
    runs: recent.length,
    tasksDone: done.length,
    averageTaskMs: timed.length ? timed.reduce((sum, { task }) => sum + (task.endedAt! - task.startedAt!), 0) / timed.length : null,
    perDay,
    runtimes: [...counts].map(([name, tasks]) => ({ name, tasks })).sort((a, b) => b.tasks - a.tasks).slice(0, 6)
  }
}
