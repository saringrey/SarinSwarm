import { describe, it, expect, vi, afterEach } from 'vitest'
import { ResourceMonitor } from '../src/main/resource-monitor'
import { parseProcessRows, processTree } from '../src/main/resource-sample'

// pid ppid cpu kb: pane-1's shell (100) runs an agent (101) that started a tool (102); pane-2's shell is 200.
const TABLE = parseProcessRows('100 1 2 1024\n101 100 30 4096\n102 101 8 2048\n200 1 1 512\n999 1 50 9999')

function sessions(entries: Record<string, number>) {
  const startedAt = Date.now() - 10_000
  return { processes: () => new Map(Object.entries(entries).map(([id, pid]) => [id, { pid, startedAt }])) }
}

describe('ResourceMonitor', () => {
  let monitor: ResourceMonitor
  afterEach(() => monitor?.stop())

  it('sums each pane over its own process tree and nothing else', async () => {
    monitor = new ResourceMonitor(sessions({ 'panel-1': 100, 'panel-2': 200 }), async () => TABLE)
    await monitor.poll()
    expect(monitor.getMetrics('panel-1')).toMatchObject({ cpu: 40, memory: 7 })
    expect(monitor.getMetrics('panel-2')).toMatchObject({ cpu: 1, memory: 0.5 })
    expect(monitor.getMetrics('panel-1')!.uptime).toBeGreaterThanOrEqual(9)
  })

  it('reports no reading rather than an invented one when a pane process is gone', async () => {
    monitor = new ResourceMonitor(sessions({ 'panel-3': 4242 }), async () => TABLE)
    await monitor.poll()
    expect(monitor.getMetrics('panel-3')).toBeUndefined()
  })

  it('forgets panes that have closed', async () => {
    const live: Record<string, number> = { 'panel-1': 100, 'panel-2': 200 }
    monitor = new ResourceMonitor({ processes: () => sessions(live).processes() }, async () => TABLE)
    await monitor.poll()
    delete live['panel-2']
    await monitor.poll()
    expect(Object.keys(monitor.getAllMetrics())).toEqual(['panel-1'])
  })

  it('only samples while someone is subscribed', async () => {
    const table = vi.fn(async () => TABLE)
    monitor = new ResourceMonitor(sessions({ 'panel-1': 100 }), table)
    expect(monitor.running).toBe(false)
    const callback = vi.fn()
    const unsubscribe = monitor.subscribe(callback)
    expect(monitor.running).toBe(true)
    await vi.waitFor(() => expect(callback).toHaveBeenCalled())
    expect(callback.mock.calls[0][0][0]).toMatchObject({ panelId: 'panel-1', agentIndex: 1 })
    unsubscribe()
    expect(monitor.running).toBe(false)
  })

  it('keeps sampling for the remaining subscribers', () => {
    monitor = new ResourceMonitor(sessions({}), async () => TABLE)
    const first = monitor.subscribe(() => {}), second = monitor.subscribe(() => {})
    first()
    expect(monitor.running).toBe(true)
    second()
    expect(monitor.running).toBe(false)
  })

  it('does not overlap a slow process-table read', async () => {
    let release!: () => void
    const table = vi.fn(() => new Promise<typeof TABLE>(resolve => { release = () => resolve(TABLE) }))
    monitor = new ResourceMonitor(sessions({ 'panel-1': 100 }), table)
    const first = monitor.poll(), second = monitor.poll()
    release(); await Promise.all([first, second])
    expect(table).toHaveBeenCalledTimes(1)
  })

  it('extracts the agent index from a pane id', () => {
    monitor = new ResourceMonitor(sessions({}), async () => [])
    const extract = (id: string) => (monitor as unknown as { extractAgentIndex(id: string): number }).extractAgentIndex(id)
    expect([extract('panel-1'), extract('panel-10'), extract('panel'), extract('other-5')]).toEqual([1, 10, 0, 5])
  })
})

describe('processTree', () => {
  it('follows descendants regardless of row order and ignores cycles', () => {
    const rows = parseProcessRows('3 2 1 1\n2 1 1 1\n1 3 1 1\n9 8 1 1')
    expect(processTree(rows, 1).map(row => row[0]).sort()).toEqual([1, 2, 3])
    expect(processTree(rows, 42)).toEqual([])
  })
})
