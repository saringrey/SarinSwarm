import { existsSync, watch, type FSWatcher } from 'node:fs'
import { delimiter, dirname } from 'node:path'

/**
 * Caches an expensive scan and marks it stale only when something it depends on
 * changes: a watched folder (credential files, PATH entries) or the age limit,
 * which covers what cannot be watched, like local model servers starting.
 */
export class ScanCache<T> {
  private value: T | null = null
  private at = 0
  private dirty = true
  private watchers: FSWatcher[] = []
  private inflight: Promise<T> | null = null

  constructor(private readonly run: () => Promise<T>, private readonly maxAgeMs = 120_000) {}

  /** Folders whose changes invalidate the cache. Missing folders are skipped; re-call to rewatch. */
  watch(folders: string[]): void {
    this.watchers.forEach(watcher => watcher.close())
    this.watchers = [...new Set(folders)].filter(folder => existsSync(folder)).flatMap(folder => {
      try {
        const watcher = watch(folder, { persistent: false }, () => this.invalidate())
        watcher.on('error', () => { this.invalidate(); watcher.close() })
        return [watcher]
      } catch { return [] }
    })
  }

  get(force = false): Promise<T> {
    if (!force && !this.dirty && this.value !== null && Date.now() - this.at < this.maxAgeMs) return Promise.resolve(this.value)
    if (!this.inflight) {
      this.dirty = false
      this.inflight = this.run().then(value => { this.value = value; this.at = Date.now(); return value }).catch(error => { this.dirty = true; throw error }).finally(() => { this.inflight = null })
    }
    return this.inflight
  }

  /** Something the scan cannot watch changed (a saved provider was added or removed). */
  invalidate(): void { this.dirty = true }

  dispose(): void { this.watchers.forEach(watcher => watcher.close()); this.watchers = [] }
}

/** The folders a provider/CLI scan reads: each credential file's folder and every PATH entry. */
export function scanFolders(credentialFiles: string[], path = process.env.PATH ?? ''): string[] {
  return [...credentialFiles.map(file => dirname(file)), ...path.split(delimiter).filter(Boolean)]
}
