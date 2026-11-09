import { execFile } from 'node:child_process'
import {readFileSync,statSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import { which,scanProviders,holdsAccess,launchCommand } from './provider-scan'
import {listSavedProviders} from './providers'
import {activeProviders,filterConfiguredModels} from '../shared/orchestrator-options'
import type { ModelRecord } from '../shared/bridge'
export function localModels(home:string,codexHome:string):ModelRecord[] {
  const found:ModelRecord[]=[]
  const read=(path:string):Record<string,unknown>|null=>{try {if(statSync(path).size>1024*1024)return null;const value:unknown=JSON.parse(readFileSync(path,'utf8'));return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null}catch{return null}}
  const add=(provider:string,name:unknown)=>{if(typeof name==='string'&&name.length<=190&&/^[a-zA-Z0-9._:-]+$/.test(name))found.push({id:`${provider}/${name}`,provider,name})}
  const codex=read(join(codexHome,'models_cache.json'))
  if(Array.isArray(codex?.models)) for(const model of codex.models) if(model&&typeof model==='object'&&model.visibility!=='hide')add('openai',model.slug)
  add('anthropic',read(join(home,'.claude','settings.json'))?.model)
  const gemini=read(join(home,'.gemini','settings.json'))?.model
  if(gemini&&typeof gemini==='object'&&'name'in gemini)add('google',gemini.name)
  return found
}
export function openCodeAccounts(paths:string[]):string[] {
  return [...new Set(paths.flatMap(path=>{
    try {
      if(statSync(path).size>256*1024) return []
      const records=JSON.parse(readFileSync(path,'utf8'))
      if(!records || typeof records!=='object' || Array.isArray(records)) return []
      return Object.entries(records).filter(([id,value])=>/^[a-zA-Z0-9._-]{1,128}$/.test(id)&&holdsAccess(value)).map(([id])=>id)
    } catch {return []}
  }))]
}
export async function listModels(providerIds:unknown=null): Promise<ModelRecord[]> {
  if(providerIds!==null && (!Array.isArray(providerIds)||providerIds.length>100||providerIds.some(id=>typeof id!=='string'||id.length>128))) throw new Error('Invalid model provider selection.')
  const command = which('opencode', process.env, process.platform)
  const providers=activeProviders([...listSavedProviders(),...await scanProviders()],providerIds as string[]|null)
  if(!providers.length) return []
  const local=localModels(homedir(),process.env.CODEX_HOME||join(homedir(),'.codex'))
  const accounts=openCodeAccounts([join(process.env.XDG_DATA_HOME||join(homedir(),'.local','share'),'opencode','auth.json'),join(process.env.XDG_CONFIG_HOME||join(homedir(),'.config'),'opencode','auth.json')])
  const configured=(models:ModelRecord[])=>[...new Map(filterConfiguredModels(models,providers,accounts).map(model=>[model.id,model])).values()].slice(0,1000)
  if(!command)return configured(local)
  return new Promise(resolve => {
    let launch: ReturnType<typeof launchCommand>
    try { launch = launchCommand(command,['models']) } catch { resolve(configured(local)); return }
    execFile(launch.command,launch.args,{ timeout:20000, maxBuffer:1024*1024, windowsHide:true },(error,output) => {
      if (error) { resolve(configured(local)); return }
      const ids = [...new Set(output.replace(/\x1b\[[0-9;]*m/g,'').split(/\r?\n/).map(line => line.trim()).filter(line => line.length<=200&&/^[a-zA-Z0-9._-]+\/[^\s]+$/.test(line)))]
      resolve(configured([...local,...ids.map(id => ({ id,provider:id.split('/')[0],name:id.slice(id.indexOf('/')+1) }))]))
    })
  })
}
