import { useEffect, useState } from 'react'
import { HStack, Text, VStack } from '@astryxdesign/core'
import type { UsageRange, UsageSummary, UsageTotals } from '../../shared/bridge'
import Segments from './Segments'
import { InlineMessage, Skeleton } from './ui/feedback'

type View = 'live' | '7d' | '30d' | 'all'
const VIEWS: { value: View; label: string; name: string }[] = [
  { value: 'live', label: 'Live', name: 'Live' },
  { value: '7d', label: '7D', name: 'Last 7 days' },
  { value: '30d', label: '30D', name: 'Last 30 days' },
  { value: 'all', label: 'All', name: 'All time' }
]

export const compact = (value: number): string =>
  value >= 1e9 ? `${(value / 1e9).toFixed(value >= 1e10 ? 0 : 1)}B` : value >= 1e6 ? `${(value / 1e6).toFixed(value >= 1e7 ? 0 : 1)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(value >= 1e4 ? 0 : 1)}K` : String(Math.round(value))
const spent = (totals: UsageTotals) => totals.input + totals.output

/** Polls the saved Claude Code and Codex logs; faster while the panel is visible. */
export function useUsage(active: boolean) {
  const [usage, setUsage] = useState<UsageSummary | null>(null), [error, setError] = useState('')
  useEffect(() => {
    if (!active || !window.swarm?.usage) return
    let alive = true
    const load = () => { if (document.visibilityState === 'visible') void window.swarm!.usage.summary().then(value => { if (alive) { setUsage(value); setError('') } }).catch(failure => { if (alive) setError(String(failure)) }) }
    load()
    const timer = setInterval(load, 4000)
    return () => { alive = false; clearInterval(timer) }
  }, [active])
  return { usage, error }
}

function Bars({ values, label }: { values: number[]; label: string }) {
  const peak = Math.max(1, ...values)
  return <svg data-usage-bars role="img" aria-label={label} viewBox={`0 0 ${values.length * 6} 40`} preserveAspectRatio="none" width="100%" height="48">
    {values.map((value, index) => <rect key={index} x={index * 6 + 1} width="4" rx="1" y={40 - Math.max(value ? 2 : 1, (value / peak) * 40)} height={Math.max(value ? 2 : 1, (value / peak) * 40)} fill="currentColor" opacity={value ? .9 : .22} />)}
  </svg>
}

function Split({ range }: { range: UsageRange }) {
  const rows = [{ name: 'Claude Code', value: range.claude }, { name: 'Codex', value: range.codex }]
  const total = Math.max(1, spent(range.total))
  return <VStack gap={2}>{rows.map(row => <VStack key={row.name} gap={1}>
    <HStack hAlign="between"><Text type="supporting">{row.name}</Text><Text type="code" color="secondary">{compact(spent(row.value))}</Text></HStack>
    <div data-usage-share><span style={{ width: `${(spent(row.value) / total) * 100}%` }} /></div>
  </VStack>)}</VStack>
}

function Tiles({ items }: { items: { label: string; value: string }[] }) {
  return <HStack gap={2} wrap="wrap">{items.map(item => <VStack key={item.label} data-usage-tile gap={1}><Text data-stat-label>{item.label}</Text><Text data-stat-value>{item.value}</Text></VStack>)}</HStack>
}

export default function UsagePanel({ active }: { active: boolean }) {
  const { usage, error } = useUsage(active)
  const [view, setView] = useState<View>('live')
  if (!window.swarm?.usage) return <Text color="secondary">Open the desktop app to see token usage.</Text>
  const range = view === 'live' ? null : usage?.ranges[view]
  return <VStack data-usage-panel gap={3}>
    <Segments label="Usage period" options={VIEWS} value={view} onChange={setView} />
    {error && <InlineMessage>{error}</InlineMessage>}
    {!usage && !error && <Skeleton label="Reading agent logs" tiles={3} chart lines={1} />}
    {usage?.scanning && <Text type="supporting" color="secondary" role="status">Still reading your history; numbers will grow.</Text>}
    {usage && view === 'live' && <>
      <Tiles items={[{ label: 'LAST MINUTE', value: compact(usage.live.lastMinute) }, { label: 'LAST 5 MIN', value: compact(usage.live.lastFive) }, { label: 'TODAY', value: compact(spent(usage.live.today)) }]} />
      <VStack gap={1}><Text data-stat-label>TOKENS PER MINUTE · LAST 30 MIN</Text><div data-usage-chart><Bars values={usage.live.perMinute} label={`Tokens per minute over the last 30 minutes, ${compact(usage.live.lastFive)} in the last five`} /></div></VStack>
      <Text type="supporting" color="secondary">Counts input and output tokens from Claude Code and Codex as they write their logs, including agents in your panes.</Text>
    </>}
    {usage && range && <>
      <Tiles items={[{ label: 'TOTAL', value: compact(spent(range.total)) }, { label: 'INPUT', value: compact(range.total.input) }, { label: 'OUTPUT', value: compact(range.total.output) }]} />
      <VStack gap={1}><Text data-stat-label>{view === 'all' ? 'LAST 30 DAYS' : 'TOKENS PER DAY'}</Text><div data-usage-chart><Bars values={range.series.map(day => day.tokens)} label={`Tokens per day: ${range.series.map(day => `${day.label} ${compact(day.tokens)}`).join(', ')}`} /></div></VStack>
      <Split range={range} />
      <Text type="supporting" color="secondary">{compact(range.total.cached)} more tokens were served from prompt cache and are not counted above.</Text>
    </>}
  </VStack>
}
