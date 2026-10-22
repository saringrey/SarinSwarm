import {describe,it,expect,vi} from 'vitest'
import {WorkspaceMutations,overlappingProjects} from '../src/main/workspace-mutations'
import {diagnosticSelection,connectionEnvironment} from '../src/main/diagnostic-selection'
import type {ProviderRecord} from '../src/shared/bridge'
describe('workspace and provider boundaries',()=>{
  it('serializes launch and review mutations and recovers after rejection',async()=>{
    const gate=new WorkspaceMutations(),order:string[]=[]
    const first=gate.run(async()=>{order.push('start');await Promise.resolve();order.push('end');throw new Error('failure')})
    const second=gate.run(()=>order.push('next'))
    await expect(first).rejects.toThrow('failure');await second
    expect(order).toEqual(['start','end','next'])
    expect(overlappingProjects('/project','/project/sub')).toBe(true)
    expect(overlappingProjects('/project','/project-other')).toBe(false)
  })
  it('never unseals another saved provider sharing an environment name',()=>{
    const providers=[{id:'a',saved:true},{id:'b',saved:true}] as ProviderRecord[]
    const unseal=vi.fn((ids:string[])=>({OPENAI_API_KEY:ids[0] === 'a' ? 'key-a':'key-b'}))
    expect(connectionEnvironment('a',providers,{},unseal)).toEqual({OPENAI_API_KEY:'key-a'})
    expect(unseal).toHaveBeenCalledExactlyOnceWith(['a'])
    connectionEnvironment(undefined,providers,{},unseal)
    expect(unseal).toHaveBeenCalledTimes(1)
  })
  it('validates diagnostic metadata without accepting arbitrary payloads',()=>{
    expect(diagnosticSelection({command:'codex',model:'private-model',providerIds:['a']})).toMatchObject({model:'private-model'})
    for(const value of [null,[],{model:9},{providerIds:[false]}])expect(()=>diagnosticSelection(value)).toThrow('Invalid diagnostic selection')
  })
})
