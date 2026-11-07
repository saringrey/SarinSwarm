import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { UsageSummary, UsageTotals } from '../shared/bridge'

// Claude Code and Codex both log every model call to disk. Reading those logs covers
// agents running in terminal panes as well as orchestrated runs, with no extra plumbing.
type Tool = 'claude' | 'codex'
type Triple = [number, number, number] // fresh input, output, cache reads
interface FileState { offset: number; size: number; messages: Map<string, Triple>; previous: Triple; carry: string }

const MINUTE = 60_000
const days = new Map<string, Record<Tool, Triple>>()
const minutes = new Map<number, number>()
const files = new Map<string, FileState>()
let inflight: Promise<void> | null = null
let lastScan = 0
let scanned = false

const dayKey = (time: number) => { const d = new Date(time); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const empty = (): UsageTotals => ({ input: 0, output: 0, cached: 0 })
const add = (target: UsageTotals, [input, output, cached]: Triple) => { target.input += input; target.output += output; target.cached += cached }

function record(tool: Tool, time: number, delta: Triple): void {
  if (!Number.isFinite(time) || (delta[0] === 0 && delta[1] === 0 && delta[2] === 0)) return
  const key = dayKey(time)
  const day = days.get(key) ?? { claude: [0, 0, 0], codex: [0, 0, 0] }
  for (let index = 0; index < 3; index++) day[tool][index] += delta[index]
  days.set(key, day)
  const minute = Math.floor(time / MINUTE)
  minutes.set(minute, (minutes.get(minute) ?? 0) + delta[0] + delta[1])
}

function read(tool: Tool, state: FileState, line: string): void {
  if (tool === 'claude') {
    if (!line.includes('"usage"')) return
    let entry: any
    try { entry = JSON.parse(line) } catch { return }
    const usage = entry?.message?.usage, id = entry?.message?.id
    if (!usage || typeof id !== 'string') return
    const next: Triple = [(usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0), usage.output_tokens ?? 0, usage.cache_read_input_tokens ?? 0]
    // A streamed reply is logged several times with a growing count: keep the largest.
    const key = `${id}:${entry.requestId ?? ''}`, before = state.messages.get(key) ?? [0, 0, 0]
    const merged = next.map((value, index) => Math.max(value, before[index])) as Triple
    state.messages.set(key, merged)
    record('claude', Date.parse(entry.timestamp), merged.map((value, index) => value - before[index]) as Triple)
    return
  }
  if (!line.includes('token_count')) return
  let entry: any
  try { entry = JSON.parse(line) } catch { return }
  const total = entry?.payload?.info?.total_token_usage
  if (entry?.payload?.type !== 'token_count' || !total) return
  const cached = total.cached_input_tokens ?? 0
  const now: Triple = [Math.max(0, (total.input_tokens ?? 0) - cached), total.output_tokens ?? 0, cached]
  // Codex reports running totals; a drop means a new conversation started in the same file.
  const reset = now[0] + now[1] < state.previous[0] + state.previous[1]
  const delta = now.map((value, index) => value - (reset ? 0 : state.previous[index])) as Triple
  state.previous = now
  record('codex', Date.parse(entry.timestamp), delta)
}

async function ingest(tool: Tool, path: string, size: number): Promise<void> {
  let state = files.get(path)
  if (!state || size < state.offset) { state = { offset: 0, size: 0, messages: new Map(), previous: [0, 0, 0], carry: '' }; files.set(path, state) }
  if (size === state.offset) return
  const handle = await open(path, 'r')
  try {
    while (state.offset < size) {
      const length = Math.min(8 * 1024 * 1024, size - state.offset)
      const buffer = Buffer.alloc(length)
      const { bytesRead } = await handle.read(buffer, 0, length, state.offset)
      if (!bytesRead) break
      state.offset += bytesRead
      const lines = (state.carry + buffer.toString('utf8', 0, bytesRead)).split('\n')
      state.carry = lines.pop() ?? ''
      for (const line of lines) read(tool, state, line)
    }
    state.size = size
  } finally { await handle.close() }
}

async function walk(root: string, found: string[] = []): Promise<string[]> {
  let entries
  try { entries = await readdir(root, { withFileTypes: true }) } catch { return found }
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) await walk(path, found)
    else if (entry.name.endsWith('.jsonl')) found.push(path)
  }
  return found
}

async function scan(): Promise<void> {
  const roots: [Tool, string][] = [['claude', join(homedir(), '.claude', 'projects')], ['codex', join(homedir(), '.codex', 'sessions')]]
  for (const [tool, root] of roots) {
    for (const path of await walk(root)) {
      try { await ingest(tool, path, (await stat(path)).size) } catch { /* a log being rotated is skipped this round */ }
    }
  }
  const cutoff = Math.floor(Date.now() / MINUTE) - 90
  for (const minute of minutes.keys()) if (minute < cutoff) minutes.delete(minute)
  scanned = true
  lastScan = Date.now()
}

function totals(from: number | null): { total: UsageTotals; claude: UsageTotals; codex: UsageTotals } {
  const result = { total: empty(), claude: empty(), codex: empty() }
  const start = from === null ? null : dayKey(from)
  for (const [key, day] of days) {
    if (start !== null && key < start) continue
    for (const tool of ['claude', 'codex'] as Tool[]) { add(result[tool], day[tool]); add(result.total, day[tool]) }
  }
  return result
}

function series(count: number, now: number): { label: string; tokens: number }[] {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() - (count - 1 - index))
    const day = days.get(dayKey(date.getTime()))
    return { label: date.toLocaleDateString([], { month: 'short', day: 'numeric' }), tokens: day ? day.claude[0] + day.claude[1] + day.codex[0] + day.codex[1] : 0 }
  })
}

export async function usageSummary(): Promise<UsageSummary> {
  if (!inflight && (!scanned || Date.now() - lastScan > 2500)) inflight = scan().finally(() => { inflight = null })
  // The first scan can take a few seconds on a long history; later calls only read what was appended.
  if (inflight && !scanned) await Promise.race([inflight, new Promise(resolve => setTimeout(resolve, 2500))])
  const now = Date.now(), minute = Math.floor(now / MINUTE)
  const perMinute = Array.from({ length: 30 }, (_, index) => minutes.get(minute - 29 + index) ?? 0)
  const ago = (daysBack: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (daysBack - 1)); return d.getTime() }
  return {
    updatedAt: lastScan,
    scanning: !scanned,
    live: { perMinute, lastMinute: perMinute[29], lastFive: perMinute.slice(25).reduce((sum, value) => sum + value, 0), today: totals(ago(1)).total },
    ranges: { '7d': { ...totals(ago(7)), series: series(7, now) }, '30d': { ...totals(ago(30)), series: series(30, now) }, all: { ...totals(null), series: series(30, now) } }
  }
}
