import type {ModelRecord, ProviderRecord, ProviderScan} from './bridge'

export const COORDINATORS = ['codex','claude','gemini','qwen','opencode'] as const
/**
 * Antigravity CLI (`agy`) is a worker only: its headless mode has no read-only or plan mode, so it cannot
 * take the coordinator's planning and review turns.
 */
export const AUTOMATED_HARNESSES = [...COORDINATORS,'agy','crush','aider','goose','cursor-agent','custom'] as const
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
  claude:[{value:'fable',label:'Claude Fable (latest)'},{value:'opus',label:'Claude Opus (latest)'},{value:'sonnet',label:'Claude Sonnet (latest)'},{value:'haiku',label:'Claude Haiku (latest)'}],
  // Slugs from `agy models` in the Antigravity CLI headless docs. Each slug carries its own effort level.
  agy:[{value:'gemini-4-neon-high',label:'Gemini 4 Neon (High)'},{value:'gemini-4-neon-xhigh',label:'Gemini 4 Neon (XHigh)'},{value:'gemini-4-neon-medium',label:'Gemini 4 Neon (Medium)'},{value:'gemini-4-neon-low',label:'Gemini 4 Neon (Low)'}]
}
/** Models a harness accepts by name without a discovered catalog. */
export function knownModels(command:string):{value:string;label:string}[] { return [...(KNOWN_MODELS[command]??[])] }
export function coordinatorModels(command:string,models:ModelRecord[]):{value:string;label:string}[] {
  const listed=models.filter(model=>command==='opencode'||model.provider===families[command]).map(model=>({value:command==='opencode'?model.id:model.name,label:command==='opencode'?`${model.name} · ${model.provider}`:model.name}))
  const known=(KNOWN_MODELS[command]??[]).filter(model=>!listed.some(item=>item.value===model.value))
  return [{value:'',label:'Configured CLI default'},...known,...listed]
}

/** Claude Code `--effort` / CLAUDE_CODE_EFFORT_LEVEL values. Which levels a model accepts is decided by the CLI. */
export const EFFORT_LEVELS = ['low','medium','high','xhigh','max'] as const
export type EffortLevel = typeof EFFORT_LEVELS[number]
/** `auto` picks a level per role; `default` leaves the CLI's own setting alone. */
export type EffortChoice = 'auto' | 'default' | EffortLevel
export const EFFORT_CHOICES: readonly EffortChoice[] = ['auto','default',...EFFORT_LEVELS]
export const isEffortChoice = (value: unknown): value is EffortChoice => typeof value === 'string' && (EFFORT_CHOICES as readonly string[]).includes(value)
export const EFFORT_OPTIONS: {value:EffortChoice;label:string}[] = [
  {value:'auto',label:'Auto by role (recommended)'},
  {value:'default',label:'Configured CLI default'},
  {value:'low',label:'Low · quick, well-scoped work'},
  {value:'medium',label:'Medium'},
  {value:'high',label:'High'},
  {value:'xhigh',label:'Extra high · long unattended builds'},
  {value:'max',label:'Max · slowest, most tokens'}
]
/** What a Claude agent is doing in a run: a worker role, or the coordinator planning or integrating. */
export type EffortPhase = 'plan' | 'integrate' | 'planner' | 'builder' | 'debugger' | 'reviewer' | 'scout'
/**
 * The effort a Claude agent runs at. Auto keeps quick read-only scouting cheap, gives planning and review
 * a full think, and saves extra high for the long unattended implementation and integration work where
 * Fable-class models gain from it. Undefined means "send nothing and let the CLI decide".
 */
export function effortFor(choice: EffortChoice | undefined, phase: EffortPhase): EffortLevel | undefined {
  if (choice === 'default') return undefined
  if (choice && choice !== 'auto') return choice
  return phase === 'scout' ? 'low' : phase === 'builder' || phase === 'debugger' || phase === 'integrate' ? 'xhigh' : 'high'
}
