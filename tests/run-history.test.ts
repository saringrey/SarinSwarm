import { afterEach, describe, expect, it, vi } from 'vitest'
import { mergeRunHistory, searchRunHistory } from '../src/renderer/lib/run-history'
import type { SwarmRun } from '../src/shared/bridge'

const run = (id: string,startedAt = 1): SwarmRun => ({id,startedAt,prompt:'Investigate login',status:'completed',targets:[],tasks:[],summary:''})

describe('retained workflow history',() => {
  it('preserves older runs and the newest snapshot per identity within the retention bound',() => {
    const older = run('old'),live = {...run('live',30),summary:'Latest finding'}
    const history = mergeRunHistory([older,...Array.from({length:25},(_,i) => run(String(i),i+2))],[live, {...live,summary:'Verified finding'}])
    expect(history).toHaveLength(20)
    expect(history[0]).toMatchObject({id:'live',summary:'Verified finding'})
    expect(history.filter(item => item.id === 'live')).toHaveLength(1)
    expect(mergeRunHistory([older],[live]).map(item => item.id)).toEqual(['live','old'])
  })
  it('searches actual findings and artifact paths case insensitively',() => {
    const report = {...run('report'),tasks:[{id:'task',title:'Repair auth',role:'debugger' as const,targetId:'agent',prompt:'Check auth',dependsOn:[],status:'completed' as const,output:'trace: invalid cookie',attempts:1,result:{outcome:'completed' as const,files:['src/auth.ts'],evidence:['Reproduced expired cookie'],tests:['auth test passed'],limitations:[],remainingWork:[]}}]}
    expect(searchRunHistory([report],' AUTH.TS ')).toEqual([report])
    expect(searchRunHistory([report],'expired cookie')).toEqual([report])
    expect(searchRunHistory([report],'invalid cookie')).toEqual([report])
    expect(searchRunHistory([report],'auth test passed')).toEqual([report])
    expect(searchRunHistory([report],'unrelated')).toEqual([])
  })
})

vi.mock('../src/renderer/lib/storage',() => ({readSetting: (_key: string,fallback: unknown) => fallback,saveSetting: vi.fn()}))
afterEach(() => {vi.unstubAllGlobals();vi.resetModules()})

it('keeps live execution events ahead of slower history and current-run loads',async () => {
  vi.resetModules()
  let publish!: (next: SwarmRun) => void,loadCurrent!: (next: SwarmRun) => void,loadHistory!: (next: SwarmRun[]) => void
  const unsubscribe = vi.fn()
  vi.stubGlobal('window',{swarm:{runs:{onChange:(callback: typeof publish) => {publish=callback;return unsubscribe},current:() => new Promise(resolve => {loadCurrent=resolve}),history:() => new Promise(resolve => {loadHistory=resolve})}}})
  const {connectRuns,getRun} = await import('../src/renderer/lib/automation')
  const disconnect = connectRuns()
  publish({...run('live',2),summary:'Live evidence'})
  loadCurrent({...run('live',2),summary:'Stale current response'})
  loadHistory([run('old'),{...run('live',2),summary:'Stale saved response'}])
  await Promise.resolve()
  expect(getRun('live')?.summary).toBe('Live evidence')
  expect(getRun('old')?.id).toBe('old')
  disconnect()
  publish({...run('live',2),summary:'Late event after disconnection'})
  expect(getRun('live')?.summary).toBe('Live evidence')
  expect(unsubscribe).toHaveBeenCalledOnce()
})
