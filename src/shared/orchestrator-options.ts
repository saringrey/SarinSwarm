import type {ModelRecord, ProviderRecord, ProviderScan} from './bridge'

export const COORDINATORS = ['codex','claude','gemini','qwen','opencode'] as const
export const AUTOMATED_HARNESSES = [...COORDINATORS,'crush','aider','goose','cursor-agent','custom'] as const
const families:Record<string,string>={codex:'openai',claude:'anthropic',gemini:'google',qwen:'qwen'}
const environments:Record<string,string>={OPENAI_API_KEY:'openai',ANTHROPIC_API_KEY:'anthropic',GEMINI_API_KEY:'google',GOOGLE_API_KEY:'google',OPENROUTER_API_KEY:'openrouter',GROQ_API_KEY:'groq',XAI_API_KEY:'xai',MISTRAL_API_KEY:'mistral',DEEPSEEK_API_KEY:'deepseek',TOGETHER_API_KEY:'together',GITHUB_TOKEN:'github-models'}

export function providerFamily(provider:ProviderRecord):string {
  return provider.id==='codex'?'openai':provider.saved ? environments[provider.env] ?? provider.id : provider.id
}
export function activeProviders(providers:ProviderRecord[],ids:string[]|null):ProviderRecord[] {
  return providers.filter(provider=>!provider.saved || ids===null || ids.includes(provider.id))
}
export function coordinatorChoices(scan:ProviderScan,ids:string[]|null) {
  const providers=activeProviders(scan.providers,ids)
  return scan.agents.filter(agent=>COORDINATORS.some(command=>command===agent.command) && providers.some(provider=>{
    if(agent.command==='opencode') return provider.agents.includes('opencode')||!!environments[provider.env]&&provider.env.endsWith('_API_KEY')&&!provider.baseUrl
    return providerFamily(provider)===families[agent.command] && (provider.saved||provider.agents.includes(agent.command))
  }))
}
export function filterConfiguredModels(models:ModelRecord[],providers:ProviderRecord[],openCodeAccounts:string[]=[]):ModelRecord[] {
  const configured=new Set(providers.flatMap(provider=>{
    // A custom endpoint's model names cannot be inferred from a public vendor catalog.
    if(provider.saved && provider.baseUrl) return [provider.id]
    return [providerFamily(provider)]
  }))
  if(providers.some(provider=>provider.id==='opencode')) openCodeAccounts.forEach(id=>configured.add(id))
  return models.filter(model=>configured.has(model.provider))
}
/** Models a harness accepts by name even when no local config lists them; the CLI resolves each alias to the newest release. */
const KNOWN_MODELS:Record<string,{value:string;label:string}[]>={
  claude:[{value:'opus',label:'Claude Opus (latest)'},{value:'sonnet',label:'Claude Sonnet (latest)'},{value:'haiku',label:'Claude Haiku (latest)'}]
}
export function coordinatorModels(command:string,models:ModelRecord[]):{value:string;label:string}[] {
  const listed=models.filter(model=>command==='opencode'||model.provider===families[command]).map(model=>({value:command==='opencode'?model.id:model.name,label:command==='opencode'?`${model.name} · ${model.provider}`:model.name}))
  const known=(KNOWN_MODELS[command]??[]).filter(model=>!listed.some(item=>item.value===model.value))
  return [{value:'',label:'Configured CLI default'},...known,...listed]
}
