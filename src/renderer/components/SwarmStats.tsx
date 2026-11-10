import { useEffect, useState } from 'react'
import { HStack, Text, VStack } from '@astryxdesign/core'
import type { SwarmBridge } from '../../shared/bridge'
import { swarmStats, type SwarmStats as Stats } from '../lib/swarm-stats'
import { elapsed } from './PaneStatusStrip'
import { runtimeLabel, type AgentPreset } from '../lib/sessions'
import { InlineMessage } from './ui/feedback'

const runtimeName = (name: string) => runtimeLabel(name as AgentPreset) === 'Custom agent' ? name : runtimeLabel(name as AgentPreset)

/** Headline numbers, runs per day, and which runtimes do the work — from saved run history. */
export default function SwarmStats({ api }: { api: SwarmBridge }) {
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState('')
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => { void api.runs.history().then(history => setStats(swarmStats(history))).catch(failure => setError(String(failure))) }, [api])
  if (error) return <InlineMessage>{error}</InlineMessage>
  if (!stats) return <Text role="status" color="secondary">Reading run history…</Text>
  const peak = Math.max(1, ...stats.perDay.map(day => day.runs)), busiest = stats.runtimes[0]?.tasks ?? 1
  const peakIndex = stats.perDay.reduce((best, day, i) => day.runs > stats.perDay[best].runs ? i : best, 0)
  return (
    <VStack data-swarm-stats gap={5}>
      <HStack gap={3} wrap="wrap">
        {[
          { label: 'Runs · 14 days', value: String(stats.runs) },
          { label: 'Tasks finished', value: String(stats.tasksDone) },
          { label: 'Average task', value: stats.averageTaskMs === null ? '—' : elapsed(stats.averageTaskMs) },
          { label: 'Busiest runtime', value: stats.runtimes[0] ? runtimeName(stats.runtimes[0].name) : '—' }
        ].map(tile => <VStack key={tile.label} data-stat-tile gap={1}><Text data-stat-label>{tile.label}</Text><Text data-stat-value>{tile.value}</Text></VStack>)}
      </HStack>

      <VStack gap={2}>
        <Text data-stat-label>RUNS PER DAY</Text>
        <div data-stat-days role="img" aria-label={`Runs per day over 14 days, peaking at ${stats.perDay[peakIndex].runs} on ${stats.perDay[peakIndex].label}`} onMouseLeave={() => setHover(null)}>
          {stats.perDay.map((day, i) => (
            <div key={day.day} data-stat-day onMouseEnter={() => setHover(i)}>
              {i === peakIndex && day.runs > 0 && <span data-stat-peak>{day.runs}</span>}
              <span data-stat-bar style={{ height: `${(day.runs / peak) * 100}%` }} data-empty={day.runs === 0 || undefined} />
            </div>
          ))}
          {hover !== null && <div data-stat-tooltip style={{ left: `${((hover + 0.5) / stats.perDay.length) * 100}%` }}>{stats.perDay[hover].label} · {stats.perDay[hover].runs} run{stats.perDay[hover].runs === 1 ? '' : 's'}</div>}
        </div>
        <HStack hAlign="between"><Text type="supporting" color="secondary">{stats.perDay[0].label}</Text><Text type="supporting" color="secondary">Today</Text></HStack>
      </VStack>

      <VStack gap={2}>
        <Text data-stat-label>TASKS BY RUNTIME</Text>
        {stats.runtimes.length ? stats.runtimes.map(runtime => (
          <HStack key={runtime.name} data-stat-runtime gap={3} vAlign="center">
            <Text style={{ width: 120, flexShrink: 0 }} maxLines={1}>{runtimeName(runtime.name)}</Text>
            <div data-stat-track><span data-stat-fill style={{ width: `${(runtime.tasks / busiest) * 100}%` }} /></div>
            <Text type="supporting" color="secondary" style={{ width: 32, textAlign: 'end' }}>{runtime.tasks}</Text>
          </HStack>
        )) : <Text type="supporting" color="secondary">No finished tasks yet. Run a task from the composer to start the record.</Text>}
      </VStack>

      <table className="sr-only">
        <caption>Runs per day</caption>
        <thead><tr><th>Day</th><th>Runs</th></tr></thead>
        <tbody>{stats.perDay.map(day => <tr key={day.day}><td>{day.label}</td><td>{day.runs}</td></tr>)}</tbody>
      </table>
    </VStack>
  )
}
