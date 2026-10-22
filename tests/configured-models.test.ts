import {it,expect,vi} from 'vitest'
import {mkdtemp,writeFile,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import type {ProviderRecord} from '../src/shared/bridge'
const fixture=vi.hoisted(()=>({providers:[] as ProviderRecord[],output:'',home:'/tmp/swarm-no-model-fixture'}))
vi.mock('node:os',async original=>({...await original<typeof import('node:os')>(),homedir:()=>fixture.home}))
vi.mock('../src/main/providers',()=>({listSavedProviders:()=>fixture.providers.filter(provider=>provider.saved)}))
vi.mock('../src/main/provider-scan',async original=>({...await original<typeof import('../src/main/provider-scan')>(),which:()=>'/fixture/opencode',scanProviders:async()=>fixture.providers.filter(provider=>!provider.saved)}))
vi.mock('node:child_process',()=>({execFile:(_command:unknown,_args:unknown,_options:unknown,callback:(error:null,output:string)=>void)=>callback(null,fixture.output)}))
import {openCodeAccounts,listModels,localModels} from '../src/main/models'
it('reads only authenticated provider IDs from bounded OpenCode credentials',async()=>{
  const folder=await mkdtemp(tmpdir()+'/swarm-model-accounts-'),path=folder+'/auth.json'
  try {
    await writeFile(path,JSON.stringify({anthropic:{type:'api',key:'test-credential-should-not-leave-main'},unconfigured:{type:'api',key:''},metadata:{name:'ordinary metadata'},'bad/key':{access:'test-access-token-with-sufficient-length'}}))
    expect(openCodeAccounts([path,folder+'/missing'])).toEqual(['anthropic'])
    await writeFile(path,'x'.repeat(256*1024+1));expect(openCodeAccounts([path])).toEqual([])
    await writeFile(path,'broken-json');expect(openCodeAccounts([path])).toEqual([])
    await expect(listModels({all:true})).rejects.toThrow('Invalid model provider selection')
  } finally {await rm(folder,{recursive:true,force:true})}
})
it('filters the CLI catalog before applying its size cap and honors disabled keys',async()=>{
  const folder=await mkdtemp(tmpdir()+'/swarm-model-catalog-')
  vi.stubEnv('XDG_DATA_HOME',folder);vi.stubEnv('XDG_CONFIG_HOME',folder);vi.stubEnv('CODEX_HOME',folder)
  try {
    fixture.providers=[{id:'openai',name:'OpenAI',kind:'api-key',env:'OPENAI_API_KEY',agents:['codex'],saved:false,detail:'configured',fingerprint:'hidden'}]
    fixture.output=[...Array.from({length:1100},(_,index)=>`unconfigured/model-${index}`),'openai/my-configured-model'].join('\n')
    expect(await listModels()).toEqual([{id:'openai/my-configured-model',provider:'openai',name:'my-configured-model'}])
    fixture.providers=[{...fixture.providers[0],id:'custom-openai',saved:true}]
    expect(await listModels([])).toEqual([])
    expect(await listModels(['custom-openai'])).toHaveLength(1)
  } finally {vi.unstubAllEnvs();await rm(folder,{recursive:true,force:true})}
})
it('lists configured CLI models without inventing vendor defaults or requiring OpenCode',async()=>{
  const folder=await mkdtemp(tmpdir()+'/swarm-local-models-')
  try {
    await mkdir(folder+'/.claude');await mkdir(folder+'/.gemini')
    await writeFile(folder+'/models_cache.json',JSON.stringify({models:[{slug:'account-model'},{slug:'hidden-model',visibility:'hide'},{slug:'bad model'}]}))
    await writeFile(folder+'/.claude/settings.json',JSON.stringify({model:'configured-claude',apiKey:'never-return-this-secret'}))
    await writeFile(folder+'/.gemini/settings.json',JSON.stringify({model:{name:'configured-gemini'}}))
    expect(localModels(folder,folder).map(model=>model.id)).toEqual(['openai/account-model','anthropic/configured-claude','google/configured-gemini'])
  } finally {await rm(folder,{recursive:true,force:true})}
})
