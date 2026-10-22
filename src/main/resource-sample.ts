import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { RuntimeResourceSample } from './runtime-controls'
const execute = promisify(execFile)

export function parseResourceSample(output: string, rootPid: number, measuredAt = Date.now()): RuntimeResourceSample {
  const rows = output.split('\n').map(line => line.trim().split(/\s+/).map(Number)).filter(row => row.length === 4 && row.every(Number.isFinite) && Number.isInteger(row[0]) && Number.isInteger(row[1]) && row[0] > 0 && row[1] >= 0 && row[2] >= 0 && row[3] >= 0)
  if (!rows.some(row => row[0] === rootPid)) return {cpuPercent:null,memoryBytes:null,measuredAt,scope:'Swarm process measurements unavailable.'}
  const owned = new Set([rootPid])
  for (let previous = -1; previous !== owned.size;) {
    previous = owned.size
    for (const row of rows) if (owned.has(row[1])) owned.add(row[0])
  }
  const selected = rows.filter(row => owned.has(row[0]))
  return {cpuPercent:selected.reduce((sum,row) => sum+row[2],0),memoryBytes:selected.reduce((sum,row) => sum+row[3]*1024,0),measuredAt,scope:'Swarm app and descendant processes. CPU is the OS lifetime average; memory is summed RSS and can include shared pages.'}
}

export async function sampleResources(rootPid: number): Promise<RuntimeResourceSample> {
  try {
    const {stdout} = await execute('/bin/ps',['-axo','pid=,ppid=,pcpu=,rss='],{timeout:3000,maxBuffer:2*1024*1024})
    return parseResourceSample(stdout,rootPid)
  } catch {
    return {cpuPercent:null,memoryBytes:null,measuredAt:Date.now(),scope:'Process measurements are unavailable on this system.'}
  }
}
