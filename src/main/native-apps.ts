import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import type { NativeAppRecord } from '../shared/bridge'

const FEATURED = [
  { id: 'com.freebuff.desktop', name: 'Freebuff' },
  { id: 'dev.zcode.app', name: 'ZCode' }
] as const
const MAX_ENTRIES = 500
const MAX_SAVED_BYTES = 64 * 1024

interface NativeAppsOptions {
  userData: string
  roots?: string[]
  platform?: NodeJS.Platform
  launch?: (path: string, background: boolean) => Promise<void>
}

function launchWithMacOS(path: string, background: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/open', [...(background ? ['-g'] : []), '-a', path], { timeout: 15_000, maxBuffer: 64 * 1024 }, error => error ? reject(error) : resolve())
  })
}

function appId(path: string): string {
  return `app-${createHash('sha256').update(path).digest('hex').slice(0, 20)}`
}

function entry(path: string, source: NativeAppRecord['source'], installed: boolean): NativeAppRecord {
  const name = basename(path).replace(/\.app$/i, '')
  const featured = FEATURED.find(item => item.name.toLowerCase() === name.toLowerCase())
  return { id: featured?.id ?? appId(path), name: featured?.name ?? name, path, installed, source: featured ? 'featured' : source }
}

/** Returns a canonical app bundle, or rejects ordinary folders and files. */
export async function validAppBundle(path: string): Promise<string> {
  if (!isAbsolute(path) || !path.toLowerCase().endsWith('.app')) throw new Error('Choose a macOS application bundle (.app).')
  try {
    const canonical = await realpath(path)
    if (!canonical.toLowerCase().endsWith('.app') || !(await stat(canonical)).isDirectory() || !(await stat(join(canonical, 'Contents', 'Info.plist'))).isFile()) {
      throw new Error('Invalid bundle')
    }
    return canonical
  } catch { throw new Error('Choose a valid macOS application bundle (.app).') }
}

export class NativeApps {
  private readonly store: string
  private readonly roots: string[]
  private readonly platform: NodeJS.Platform
  private readonly launch: (path: string, background: boolean) => Promise<void>

  constructor(options: NativeAppsOptions) {
    this.store = join(options.userData, 'native-apps.json')
    this.roots = options.roots ?? ['/Applications', '/System/Applications', join(homedir(), 'Applications')]
    this.platform = options.platform ?? process.platform
    this.launch = options.launch ?? launchWithMacOS
  }

  private macOS(): void {
    if (this.platform !== 'darwin') throw new Error('Opening macOS apps is available only on macOS.')
  }

  private async saved(): Promise<string[]> {
    try {
      if ((await stat(this.store)).size > MAX_SAVED_BYTES) return []
      const data: unknown = JSON.parse(await readFile(this.store, 'utf8'))
      return Array.isArray(data) ? data.filter((path): path is string => typeof path === 'string' && isAbsolute(path) && path.toLowerCase().endsWith('.app')).slice(0, 100) : []
    } catch { return [] }
  }

  private async discover(): Promise<string[]> {
    const paths: string[] = []
    const visit = async (directory: string, depth: number): Promise<void> => {
      if (paths.length >= MAX_ENTRIES) return
      try {
        for (const item of await readdir(directory, { withFileTypes: true })) {
          if (!item.isDirectory() || item.name.startsWith('.')) continue
          const path = join(directory, item.name)
          if (item.name.toLowerCase().endsWith('.app')) paths.push(path)
          else if (depth === 0) await visit(path, 1)
          if (paths.length >= MAX_ENTRIES) break
        }
      } catch { /* An absent or protected application folder is simply skipped. */ }
    }
    await Promise.all(this.roots.map(root => visit(root, 0)))
    return paths
  }

  async list(): Promise<NativeAppRecord[]> {
    if (this.platform !== 'darwin') return []
    const [found, saved] = await Promise.all([this.discover(), this.saved()])
    const records = await Promise.all([...found, ...saved].map(async (path, index) => {
      try { return entry(await validAppBundle(path), index < found.length ? 'installed' : 'added', true) }
      catch { return index < found.length ? null : entry(path, 'added', false) }
    }))
    const unique = new Map<string, NativeAppRecord>()
    for (const record of records) if (record && (!unique.has(record.id) || (!unique.get(record.id)!.installed && record.installed))) unique.set(record.id, record)
    const order = (item: NativeAppRecord) => FEATURED.findIndex(featured => featured.id === item.id)
    return [...unique.values()].sort((a, b) => {
      const first = order(a), second = order(b)
      if (first !== second) return (first < 0 ? FEATURED.length : first) - (second < 0 ? FEATURED.length : second)
      return a.name.localeCompare(b.name)
    })
  }

  async add(path: string, replaceId?: string): Promise<NativeAppRecord> {
    this.macOS()
    const canonical = await validAppBundle(path)
    const saved = await this.saved()
    const retained = replaceId ? saved.filter(item => entry(item, 'added', false).id !== replaceId) : saved
    if (replaceId && retained.length === saved.length) throw new Error('That app is no longer saved. Add it as a new app.')
    const next = [...new Set([...retained, canonical])]
    if (JSON.stringify(next) !== JSON.stringify(saved)) {
      const temporary = `${this.store}.${process.pid}.${randomUUID()}.tmp`
      await mkdir(dirname(this.store), { recursive: true })
      await writeFile(temporary, JSON.stringify(next))
      await rename(temporary, this.store)
    }
    return entry(canonical, 'added', true)
  }

  async open(id: string, background = false): Promise<NativeAppRecord> {
    this.macOS()
    if (typeof background !== 'boolean') throw new Error('Invalid app launch mode.')
    if (typeof id !== 'string' || id.length > 128) throw new Error('App is not in the app list.')
    const selected = (await this.list()).find(item => item.id === id)
    if (!selected) throw new Error('App is not in the app list. Re-scan or add it again.')
    if (!selected.installed) throw new Error(`${selected.name} was moved or removed. Locate it again with Add app.`)
    let path: string
    try { path = await validAppBundle(selected.path) }
    catch { throw new Error(`${selected.name} was moved or removed. Locate it again with Add app.`) }
    try { await this.launch(path,background) }
    catch (error) { throw new Error(`Could not open ${selected.name}: ${String(error)}`) }
    return {...selected,path}
  }
}
