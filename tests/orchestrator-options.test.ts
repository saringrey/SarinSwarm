import {describe,it,expect} from 'vitest'
import {activeProviders,coordinatorChoices,coordinatorModels,filterConfiguredModels} from '../src/shared/orchestrator-options'
import type {ProviderRecord} from '../src/shared/bridge'
import {diagnoseProviders} from '../src/main/provider-diagnostics'
const provider=(id:string,patch:Partial<ProviderRecord>={}):ProviderRecord=>({id,name:id,kind:'api-key',detail:'configured',env:'',fingerprint:'hidden',agents:['opencode'],saved:false,...patch})
const models=['openai/gpt-configured','anthropic/claude-configured','unconfigured/not-yours'].map(id=>({id,provider:id.split('/')[0],name:id.split('/')[1]}))
describe('configured orchestrator choices',()=>{
  it('hides catalogs for providers without configured access',()=>{
    expect(filterConfiguredModels(models,[provider('codex')]).map(model=>model.id)).toEqual(['openai/gpt-configured'])
    expect(filterConfiguredModels(models,[])).toEqual([])
  })
  it('uses actual OpenCode account families, not its entire public catalog',()=>{
    expect(filterConfiguredModels(models,[provider('opencode')],['anthropic']).map(model=>model.id)).toEqual(['anthropic/claude-configured'])
    expect(filterConfiguredModels(models,[],['anthropic'])).toEqual([])
  })
  it('excludes disabled saved keys and does not guess custom endpoint models',()=>{
    const saved=provider('custom-1',{saved:true,env:'OPENAI_API_KEY',baseUrl:'https://private.example/v1'})
    expect(activeProviders([saved,provider('codex')],[]).map(provider=>provider.id)).toEqual(['codex'])
    expect(filterConfiguredModels(models,[saved])).toEqual([])
  })
  it('requires both an installed compatible harness and configured access',()=>{
    const scan={providers:[provider('custom-anthropic',{saved:true,env:'ANTHROPIC_API_KEY',agents:['codex','opencode']})],agents:['codex','claude','opencode'].map(command=>({command,label:command,path:'/bin/'+command})),scannedAt:1}
    expect(coordinatorChoices(scan,null).map(agent=>agent.command)).toEqual(['claude','opencode'])
    expect(coordinatorChoices(scan,[])).toEqual([])
  })
  it('passes native CLI model names and preserves OpenCode provider prefixes',()=>{
    expect(coordinatorModels('claude',models).map(model=>model.value)).toEqual(['','fable','opus','sonnet','haiku','claude-configured'])
    expect(coordinatorModels('opencode',models)[1].value).toBe('openai/gpt-configured')
    expect(coordinatorModels('agy',models).map(model=>model.value)).toEqual(['','gemini-4-neon-high','gemini-4-neon-xhigh','gemini-4-neon-medium','gemini-4-neon-low'])
  })
  it('does not treat a GitHub token as a Codex model account',()=>{
    expect(coordinatorChoices({providers:[provider('github',{agents:['codex','opencode']})],agents:[{command:'codex',label:'Codex',path:'/bin/codex'}],scannedAt:1},null)).toEqual([])
  })
  it('offers OpenCode for an existing standard API account it can read',()=>{
    expect(coordinatorChoices({providers:[provider('openai',{env:'OPENAI_API_KEY',agents:['codex']})],agents:[{command:'opencode',label:'OpenCode',path:'/bin/opencode'}],scannedAt:1},null)).toHaveLength(1)
  })
  it('keeps provider diagnostics consistent with native CLI model names and saved keys',()=>{
    const scan={providers:[provider('custom-anthropic',{saved:true,env:'ANTHROPIC_API_KEY',agents:['opencode','codex']})],agents:[{command:'claude',label:'Claude Code',path:'/bin/claude'}],scannedAt:1}
    const diagnostics=diagnoseProviders(scan,models,{command:'claude',model:'claude-configured'})
    expect(diagnostics.some(item=>['auth:claude','model:selected'].includes(item.id))).toBe(false)
    expect(diagnoseProviders(scan,models,{command:'codex',model:'claude-configured'}).some(item=>item.id==='model:selected')).toBe(true)
  })
})
