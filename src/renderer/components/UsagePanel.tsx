import { useEffect, useState } from 'react'
import { HStack, Text, VStack } from '@astryxdesign/core'
import type { UsageSummary, UsageTotals } from '../../shared/bridge'
import Segments from './Segments'
import { InlineMessage, Skeleton } from './ui/feedback'

type View = 'today' | '7d' | 'all'
const VIEWS: { value: View; label: string; name: string }[] = [
  { value: 'today', label: 'Today', name: 'Today' },
  { value: '7d', label: '7 days', name: 'Last 7 days' },
  { value: 'all', label: 'All time', name: 'All time' }
]

export const compact = (value: number): string =>
  value >= 1e9 ? `${(value / 1e9).toFixed(value >= 1e10 ? 0 : 1)}B` : value >= 1e6 ? `${(value / 1e6).toFixed(value >= 1e7 ? 0 : 1)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(value >= 1e4 ? 0 : 1)}K` : String(Math.round(value))
const spent = (totals: UsageTotals) => totals.input + totals.output

/** Polls the saved Claude Code and Codex logs while the panel is visible. */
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
  return <svg data-usage-bars role="img" aria-label={label} viewBox={`0 0 ${values.length * 6} 40`} preserveAspectRatio="none" width="100%" height="44">
    {values.map((value, index) => <rect key={index} x={index * 6 + 1} width="4" rx="1" y={40 - Math.max(value ? 2 : 1, (value / peak) * 40)} height={Math.max(value ? 2 : 1, (value / peak) * 40)} fill="currentColor" opacity={value ? .9 : .2} />)}
  </svg>
}

export default function UsagePanel({ active }: { active: boolean }) {
  const { usage, error } = useUsage(active)
  const [view, setView] = useState<View>('today')
  const range = view === 'today' ? null : usage?.ranges[view]
  const totals = view === 'today' ? usage?.live.today : range?.total
  const bars = view === 'today' ? usage?.live.perMinute : range?.series.map(day => day.tokens)
  const share = range ? [{ name: 'Claude Code', value: spent(range.claude) }, { name: 'Codex', value: spent(range.codex) }] : []
  return <VStack as="section" data-side-card data-usage-panel aria-label="Token usage" gap={3}>
    <Text data-stat-label>USAGE</Text>
    <Segments label="Usage period" options={VIEWS} value={view} onChange={setView} />
    {!window.swarm?.usage && <Text type="supporting" color="secondary">Open the desktop app to see token usage.</Text>}
    {error && <InlineMessage>{error}</InlineMessage>}
    {window.swarm?.usage && !usage && !error && <Skeleton label="Reading agent logs" chart lines={1} />}
    {totals && bars && <>
      <HStack vAlign="end" gap={2}><Text data-usage-total>{compact(spent(totals))}</Text><Text type="supporting" color="secondary">tokens{usage?.scanning ? ' · still counting' : ''}</Text></HStack>
      <div data-usage-chart><Bars values={bars} label={view === 'today' ? 'Tokens per minute over the last 30 minutes' : `Tokens per day, ${compact(spent(totals))} in total`} /></div>
      <HStack data-usage-split gap={3}>
        {[['In', totals.input], ['Out', totals.output], ['Cached', totals.cached]].map(([name, value]) => <VStack key={name} gap={0}><Text data-stat-label>{name}</Text><Text type="code">{compact(value as number)}</Text></VStack>)}
      </HStack>
      {share.some(row => row.value > 0) && <VStack gap={2}>{share.map(row => <VStack key={row.name} gap={1}>
        <HStack hAlign="between"><Text type="supporting">{row.name}</Text><Text type="code" color="secondary">{compact(row.value)}</Text></HStack>
        <div data-usage-share><span style={{ width: `${(row.value / Math.max(1, spent(totals))) * 100}%` }} /></div>
      </VStack>)}</VStack>}
    </>}
  </VStack>
}
