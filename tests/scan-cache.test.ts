import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, watch, writeFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ScanCache, scanFolders } from '../src/main/scan-cache'

vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return { ...fs, watch: vi.fn(fs.watch) }
})

describe('provider scan cache', () => {
  it('reuses a fresh result, and rescans when forced, invalidated or stale', async () => {
    let runs = 0
    const cache = new ScanCache(async () => ++runs, 50)
    expect(await cache.get()).toBe(1)
    expect(await cache.get()).toBe(1)
    expect(await cache.get(true)).toBe(2)
    cache.invalidate()
    expect(await cache.get()).toBe(3)
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(await cache.get()).toBe(4)
  })
  it('shares one in-flight scan between callers', async () => {
    let runs = 0
    const cache = new ScanCache(async () => { runs++; await new Promise(resolve => setTimeout(resolve, 20)); return runs })
    await Promise.all([cache.get(), cache.get(), cache.get()])
    expect(runs).toBe(1)
  })
  it('preserves invalidation received while a scan is in flight', async () => {
    let finish!: (value: number) => void
    let runs = 0
    const cache = new ScanCache(() => ++runs === 1 ? new Promise<number>(resolve => { finish = resolve }) : Promise.resolve(runs))
    const pending = cache.get()
    cache.invalidate()
    finish(1)
    expect(await pending).toBe(1)
    expect(await cache.get()).toBe(2)
  })
  it('retries a failed refresh instead of serving the previous cached result', async () => {
    let runs = 0
    const cache = new ScanCache(async () => { if (++runs === 2) throw new Error('Scan failed'); return runs })
    expect(await cache.get()).toBe(1)
    await expect(cache.get(true)).rejects.toThrow('Scan failed')
    expect(await cache.get()).toBe(3)
  })
  it('closes a failed watcher and invalidates discovery without crashing', async () => {
    const watcher = Object.assign(new EventEmitter(), { close: vi.fn(), ref: vi.fn(), unref: vi.fn() })
    vi.mocked(watch).mockReturnValueOnce(watcher)
    let runs = 0
    const cache = new ScanCache(async () => ++runs)
    try {
      cache.watch([tmpdir()])
      expect(await cache.get()).toBe(1)
      watcher.emit('error', new Error('EMFILE'))
      expect(watcher.close).toHaveBeenCalledOnce()
      expect(await cache.get()).toBe(2)
    } finally { cache.dispose() }
  })
  it('a change in a watched folder marks the cache stale', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'swarm-watch-'))
    let runs = 0
    const cache = new ScanCache(async () => ++runs)
    try {
      cache.watch([dir])
      await cache.get()
      // Exercise native delivery without assuming watcher startup or event counts.
      await expect.poll(() => {
        writeFileSync(join(dir, 'credentials.json'), '{}')
        return cache.get()
      }, { timeout: 3000 }).toBeGreaterThan(1)
    } finally { cache.dispose(); rmSync(dir, { recursive: true, force: true }) }
  })
  it('watches each credential folder and every PATH entry', () => {
    expect(scanFolders(['/home/u/.claude/.credentials.json'], '/usr/bin:/opt/homebrew/bin')).toEqual(['/home/u/.claude', '/usr/bin', '/opt/homebrew/bin'])
  })
})
