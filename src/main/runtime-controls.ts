export interface RuntimeLimits { maxConcurrentAgents: number; spendingLimitUsd: number | null }
export interface RuntimeUsageReport { source: string; costUsd: number; kind: 'reported' | 'estimated'; at: number }
export interface RuntimeSpending {
  reportedUsd: number | null
  estimatedUsd: number | null
  limitUsd: number | null
  limitReached: boolean
  coverage: 'unavailable' | 'partial'
  updatedAt: number | null
  explanation: string
}
export interface RuntimeResourceSample {
  cpuPercent: number | null
  memoryBytes: number | null
  measuredAt: number
  scope: string
}
export interface RuntimeSnapshot {
  limits: RuntimeLimits
  spending: RuntimeSpending
  resources: RuntimeResourceSample | null
  activeAgents: number
  queuedAgents: number
  configurationError?: string
}

export function validateRuntimeLimits(value: unknown): RuntimeLimits {
  const limits = value as RuntimeLimits | null
  if (!limits || !Number.isInteger(limits.maxConcurrentAgents) || limits.maxConcurrentAgents < 1 || limits.maxConcurrentAgents > 8 || (limits.spendingLimitUsd !== null && (!Number.isFinite(limits.spendingLimitUsd) || limits.spendingLimitUsd <= 0))) throw new Error('Choose a concurrency cap from 1–8 and a positive USD spending limit, or no spending limit.')
  return {maxConcurrentAgents:limits.maxConcurrentAgents,spendingLimitUsd:limits.spendingLimitUsd}
}

export class RuntimeControls {
  private limits: RuntimeLimits = {maxConcurrentAgents:8,spendingLimitUsd:null}
  private reports = new Map<string,RuntimeUsageReport>()
  getLimits(): RuntimeLimits { return {...this.limits} }
  setLimits(value: unknown): RuntimeLimits { this.limits = validateRuntimeLimits(value); return this.getLimits() }
  resetUsage(): void { this.reports.clear() }
  reportUsage(value: RuntimeUsageReport): void {
    if (!value || typeof value.source !== 'string' || !value.source.trim() || value.source.length > 200 || !['reported','estimated'].includes(value.kind) || !Number.isFinite(value.costUsd) || value.costUsd < 0 || !Number.isFinite(value.at) || value.at <= 0) throw new Error('Invalid cumulative usage report.')
    const previous = this.reports.get(value.source)
    if (previous?.kind === 'reported' && value.kind === 'estimated') throw new Error('A reported cost cannot be replaced with an estimate.')
    if (previous && (previous.at > value.at || (previous.kind === value.kind && previous.costUsd > value.costUsd))) throw new Error('Usage reports must be cumulative and current.')
    if (this.reports.size >= 100 && !previous) throw new Error('Too many usage sources.')
    this.reports.set(value.source,{...value})
  }
  spending(): RuntimeSpending {
    const values = [...this.reports.values()]
    const reported = values.filter(value => value.kind === 'reported'), estimated = values.filter(value => value.kind === 'estimated')
    const reportedUsd = reported.length ? reported.reduce((total,value) => total+value.costUsd,0) : null
    return {
      reportedUsd,estimatedUsd:estimated.length ? estimated.reduce((total,value) => total+value.costUsd,0) : null,
      limitUsd:this.limits.spendingLimitUsd,limitReached:reportedUsd !== null && this.limits.spendingLimitUsd !== null && reportedUsd >= this.limits.spendingLimitUsd,
      coverage:reported.length ? 'partial' : 'unavailable',updatedAt:values.length ? Math.max(...values.map(value => value.at)) : null,
      explanation:reported.length ? 'Reported costs cover only connected reporting sources. The limit stops further work when those reports reach it; delayed or unreported charges can exceed it.' : 'Providers have not reported this run’s spending. Estimates are separate; spending limits cannot be enforced without reported costs.'
    }
  }
}
