import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { RuntimeResourceSample } from './runtime-controls'
const execute = promisify(execFile)

const UNIX_SCOPE = 'Swarm app and descendant processes. CPU is the OS lifetime average; memory is summed RSS and can include shared pages.'
const WINDOWS_SCOPE = 'Swarm app and descendant processes. CPU is the current per-core percentage; memory is summed working sets and can include shared pages.'
/** Windows has no ps. One counter query prints the same `pid ppid cpu kb` rows the parser reads. */
export const WINDOWS_SAMPLE_SCRIPT = "Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object IDProcess -gt 0 | ForEach-Object { '{0} {1} {2} {3}' -f $_.IDProcess, $_.CreatingProcessID, $_.PercentProcessorTime, [int64]($_.WorkingSet / 1024) }"

/** One `pid ppid cpu kb` row per process, as printed by `ps` or the Windows counter query. */
export type ProcessRow = [pid: number, ppid: number, cpu: number, kilobytes: number]

export function parseProcessRows(output: string): ProcessRow[] {
  return output.split('\n').map(line => line.trim().split(/\s+/).map(Number)).filter((row): row is ProcessRow => row.length === 4 && row.every(Number.isFinite) && Number.isInteger(row[0]) && Number.isInteger(row[1]) && row[0] > 0 && row[1] >= 0 && row[2] >= 0 && row[3] >= 0)
}

/** The root process and every process descended from it, or an empty list when the root is not running. */
export function processTree(rows: ProcessRow[], rootPid: number): ProcessRow[] {
  if (!rows.some(row => row[0] === rootPid)) return []
  const children = new Map<number, number[]>()
  for (const row of rows) { const list = children.get(row[1]); if (list) list.push(row[0]); else children.set(row[1], [row[0]]) }
  const owned = new Set([rootPid])
  for (const queue = [rootPid]; queue.length;) for (const child of children.get(queue.pop()!) ?? []) if (!owned.has(child)) { owned.add(child); queue.push(child) }
  return rows.filter(row => owned.has(row[0]))
}

export function parseResourceSample(output: string, rootPid: number, measuredAt = Date.now(), scope = UNIX_SCOPE): RuntimeResourceSample {
  const selected = processTree(parseProcessRows(output), rootPid)
  if (!selected.length) return {cpuPercent:null,memoryBytes:null,measuredAt,scope:'Swarm process measurements unavailable.'}
  return {cpuPercent:selected.reduce((sum,row) => sum+row[2],0),memoryBytes:selected.reduce((sum,row) => sum+row[3]*1024,0),measuredAt,scope}
}

/** Reads the whole process table once; callers measure as many process trees from it as they need. */
export async function readProcessTable(): Promise<{ output: string; scope: string }> {
  if (process.platform === 'win32') {
    const powershell = join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
    const {stdout} = await execute(powershell,['-NoProfile','-NonInteractive','-Command',WINDOWS_SAMPLE_SCRIPT],{timeout:8000,maxBuffer:2*1024*1024,windowsHide:true})
    return { output: stdout, scope: WINDOWS_SCOPE }
  }
  const {stdout} = await execute('/bin/ps',['-axo','pid=,ppid=,pcpu=,rss='],{timeout:3000,maxBuffer:2*1024*1024})
  return { output: stdout, scope: UNIX_SCOPE }
}

export async function sampleResources(rootPid: number): Promise<RuntimeResourceSample> {
  try {
    const { output, scope } = await readProcessTable()
    return parseResourceSample(output,rootPid,Date.now(),scope)
  } catch {
    return {cpuPercent:null,memoryBytes:null,measuredAt:Date.now(),scope:'Process measurements are unavailable on this system.'}
  }
}
