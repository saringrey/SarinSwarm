import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { RunRequest, SwarmRun } from '../shared/bridge'

export interface RunRecovery {
  id: string
  interruptedAt: number
  run: SwarmRun
  request: RunRequest | null
  resumableTaskIds: string[]
  state: 'pending' | 'claimed'
  processIds: number[] | null
  liveProcessIds: number[]
  reason?: string
}
interface RecoveryRecord extends Omit<RunRecovery,'state'> { state: 'pending' | 'discarded' | 'resumed'; resumedRunId?: string }
const validId = (id: string) => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)
const alive = (pid: number) => { try { process.kill(pid,0); return true } catch (error) { return (error as NodeJS.ErrnoException).code !== 'ESRCH' } }

export class RunRecoveryStore {
  private remembers: Promise<void> = Promise.resolve()
  constructor(private userData: string) {}
  private path(id: string): string { if (!validId(id)) throw new Error('Invalid recovery id.'); return join(this.userData,'runs','recovery',id+'.json') }
  private async save(path: string, value: unknown): Promise<void> {
    await mkdir(join(this.userData,'runs','recovery'),{recursive:true,mode:0o700})
    await writeFile(path+'.tmp',JSON.stringify(value),{mode:0o600})
    await rename(path+'.tmp',path)
  }
  async saveRequest(id: string, request: RunRequest): Promise<void> {
    if (!validId(id)) throw new Error('Invalid run id.')
    const directory = join(this.userData,'runs','requests')
    await mkdir(directory,{recursive:true,mode:0o700})
    const path = join(directory,id+'.json')
    await writeFile(path+'.tmp',JSON.stringify(request),{mode:0o600}); await rename(path+'.tmp',path)
  }
  async saveProcesses(id: string, processIds: number[], launching = false): Promise<void> {
    if (!validId(id)) throw new Error('Invalid run id.')
    const directory = join(this.userData,'runs','processes')
    await mkdir(directory,{recursive:true,mode:0o700})
    const path = join(directory,id+'.json')
    await writeFile(path+'.tmp',JSON.stringify({processIds,launching}),{mode:0o600}); await rename(path+'.tmp',path)
  }
  remember(run: SwarmRun): Promise<void> {
    const save = this.remembers.then(() => this.rememberOnce(run))
    this.remembers = save.catch(() => undefined)
    return save
  }
  private async rememberOnce(run: SwarmRun): Promise<void> {
    const path = this.path(run.id)
    try { await stat(path); return } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
    let request: RunRequest | null = null
    try {
      const path = join(this.userData,'runs','requests',run.id+'.json')
      if ((await stat(path)).size > 1024*1024) throw new Error('Saved request is too large.')
      request = JSON.parse(await readFile(path,'utf8'))
    } catch { request = null }
    let processIds: number[] | null = null
    try {
      const path = join(this.userData,'runs','processes',run.id+'.json')
      if ((await stat(path)).size > 4096) throw new Error('Saved process list is too large.')
      const saved = JSON.parse(await readFile(path,'utf8'))
      const ids: unknown = Array.isArray(saved) ? saved : saved?.processIds
      if (!Array.isArray(ids) || ids.length > 32 || ids.some(pid => !Number.isInteger(pid) || pid < 1)) throw new Error('Saved process list is invalid.')
      processIds = !Array.isArray(saved) && saved.launching !== false ? null : ids
    } catch { processIds = null }
    const record: RecoveryRecord = {id:run.id,interruptedAt:Date.now(),run:structuredClone(run),request,processIds,liveProcessIds:[],resumableTaskIds:run.tasks.filter(task => task.status !== 'completed').map(task => task.id),state:'pending',...(!request ? {reason:'This older run has no saved launch configuration. Its brief and evidence remain available in history.'} : {})}
    await this.save(path,record)
  }
  private async read(id: string): Promise<RecoveryRecord> {
    const path = this.path(id)
    if ((await stat(path)).size > 5*1024*1024) throw new Error('Saved recovery record is too large.')
    const entry = JSON.parse(await readFile(path,'utf8')) as RecoveryRecord
    if (!entry || entry.id !== id || entry.run?.id !== id || !Number.isFinite(entry.interruptedAt) || !Array.isArray(entry.run.tasks) || !Array.isArray(entry.resumableTaskIds) || !['pending','discarded','resumed'].includes(entry.state)) throw new Error('Saved recovery record is invalid.')
    entry.processIds ??= null
    if (entry.processIds !== null && (!Array.isArray(entry.processIds) || entry.processIds.length > 32 || entry.processIds.some(pid => !Number.isInteger(pid) || pid < 1))) throw new Error('Saved recovery process identities are invalid.')
    return entry
  }
  async list(): Promise<RunRecovery[]> {
    let names: string[]
    try { names = await readdir(join(this.userData,'runs','recovery')) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error }
    const entries: RunRecovery[] = []
    for (const name of names.filter(name => /^[a-f0-9-]{36}\.json$/.test(name)).slice(-100)) {
      const entry = await this.read(name.slice(0,-5))
      if (entry.state !== 'pending') continue
      let claimed = false
      try { await stat(this.path(entry.id)+'.claim'); claimed = true } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      const liveProcessIds = entry.processIds?.filter(alive) ?? []
      entries.push({...entry,liveProcessIds,state:claimed ? 'claimed' : 'pending',...(claimed ? {reason:'A recovery was already claimed. Check current runs and saved history before starting a new run; automatic replay is disabled.'} : liveProcessIds.length ? {reason:`Saved agent processes are still present (${liveProcessIds.join(', ')}). Stop or inspect them before recovery; they will not be terminated automatically.`} : entry.processIds === null && entry.request ? {reason:'Saved agent process identities are unavailable. Inspect existing processes and start a new run manually rather than replaying this run.'} : {})})
    }
    return entries.sort((a,b) => b.interruptedAt-a.interruptedAt)
  }
  async claim(id: string): Promise<RunRecovery> {
    const record = await this.read(id)
    if (record.state !== 'pending') throw new Error('Recovery choice is stale. Refresh interrupted runs.')
    let file
    try { file = await open(this.path(id)+'.claim','wx',0o600) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('Recovery was already claimed. Refresh interrupted runs.'); throw error }
    await file.close()
    const current = await this.read(id)
    if (current.state !== 'pending') { await this.release(id); throw new Error('Recovery choice is stale. Refresh interrupted runs.') }
    return {...current,liveProcessIds:current.processIds?.filter(alive) ?? [],state:'claimed'}
  }
  async release(id: string): Promise<void> { await rm(this.path(id)+'.claim',{force:true}) }
  async resolve(id: string, resumedRunId?: string): Promise<void> {
    const record = await this.read(id)
    await this.save(this.path(id),{...record,state:resumedRunId ? 'resumed' : 'discarded',resumedRunId})
    await this.release(id)
  }
}
