import {describe,it,expect} from 'vitest'
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {Orchestrator,parsePlan} from '../src/main/orchestrator'
import {parseMissionCommand} from '../src/renderer/lib/mission-command'
import type {RunRequest,RunTarget,RunTask,TaskResult} from '../src/shared/bridge'

const targets:RunTarget[]=[{id:'a',name:'Builder',harness:'codex'},{id:'b',name:'Inspector',harness:'opencode'}]
const request:RunRequest={prompt:'Build a feature',cwd:process.cwd(),coordinator:'codex',targets,providerIds:[],skillIds:[],concurrency:2,retries:1,timeoutMinutes:1}
const task=(id:string,targetId='a',dependsOn:string[]=[],role:RunTask['role']='builder')=>({id,targetId,dependsOn,role,title:id,prompt:'Perform '+id,resources:[id+'.ts']})
const report=(outcome:TaskResult['outcome']='completed')=>'TASK_RESULT: '+JSON.stringify({outcome,files:[],evidence:['Checked actual fixture acceptance criteria.'],tests:[],limitations:[],remainingWork:outcome==='blocked'?['Dependency needs repair']:[]})
async function fixture(execute:NonNullable<ConstructorParameters<typeof Orchestrator>[0]['execute']>) {
  const directory=await mkdtemp(tmpdir()+'/swarm-orchestration-audit-')
  const orchestrator=new Orchestrator({userData:directory,environment:()=>({}),skills:async()=>'',screenshot:async()=>Buffer.from(''),input:async()=>{},emit:()=>{},execute})
  return {orchestrator,finish:async()=>{await expect.poll(()=>orchestrator.current()?.status).toMatch(/^(completed|failed|cancelled)$/);await orchestrator.history();return orchestrator.current()!},cleanup:async()=>{await orchestrator.dispose();await rm(directory,{recursive:true,force:true})}}
}

describe('tasking orchestration audit regressions',()=>{
  it('keeps email addresses, scoped packages, code formatting and indentation in ordinary requests',()=>{
    const prompt='Fix grey@example.com and @astryxdesign/core\n\n```ts\n  const x = 1\n```'
    expect(parseMissionCommand(prompt,targets)).toEqual({prompt,intent:undefined,targetIds:[]})
    expect(parseMissionCommand('Implement this @a\n\n  preserve indentation',targets)).toMatchObject({prompt:'Implement this\n\n  preserve indentation',targetIds:['a']})
    expect(()=>parseMissionCommand('Implement @missing',targets)).toThrow(/No active agent/)
  })
  it('rejects read-only roles assigned to a write-only harness before dispatch',()=>{
    expect(()=>parsePlan(JSON.stringify({tasks:[task('inspect','writer',[],'reviewer')]}),[{id:'writer',name:'Aider',harness:'aider'}])).toThrow(/read-only/i)
  })
  it('repairs a rejected plan within the retry budget and dispatches only validated assignments',async()=>{
    let plans=0,workers=0
    const f=await fixture(async(target,prompt,readOnly)=>{
      if(target.id==='coordinator'&&readOnly){plans++;if(plans===2)expect(prompt).toContain('previous plan');return JSON.stringify({tasks:[task('build',plans===1?'missing':'a')]})}
      if(target.id!=='coordinator')workers++
      return report()
    })
    try{await f.orchestrator.start(request);const run=await f.finish();expect(run.status,run.error).toBe('completed');expect(plans).toBe(2);expect(workers).toBe(1);expect(run.events?.some(event=>event.type==='retry')).toBe(true)}finally{await f.cleanup()}
  })
  it('stops after the configured plan repair budget without dispatching workers',async()=>{
    let plans=0,workers=0
    const f=await fixture(async(target)=>{if(target.id==='coordinator'){plans++;return JSON.stringify({tasks:[task('build','missing')]})}workers++;return report()})
    try{await f.orchestrator.start(request);expect((await f.finish()).status).toBe('failed');expect(plans).toBe(2);expect(workers).toBe(0)}finally{await f.cleanup()}
  })
  it.each(['blocked','unverified'] as const)('does not unlock implementation after an explicitly %s scout report',async outcome=>{
    let builders=0
    const f=await fixture(async(target,_prompt,readOnly)=>{
      if(target.id==='coordinator'&&readOnly)return JSON.stringify({tasks:[task('inspect','a',[],'scout'),task('build','b',['inspect'])]})
      if(target.id==='b')builders++
      return report(target.id==='a'?outcome:'completed')
    })
    try{await f.orchestrator.start(request);const run=await f.finish();expect(run.status).toBe('failed');expect(builders).toBe(0);expect(run.tasks.map(task=>task.status)).toEqual(['failed','failed'])}finally{await f.cleanup()}
  })
  it('uses the final review verdict and blocks dependent work as well as integration',async()=>{
    let builders=0
    const f=await fixture(async(target,prompt,readOnly)=>{
      if(target.id==='coordinator'&&readOnly)return JSON.stringify({tasks:[task('review','a',[],'reviewer'),task('build','b',['review'])]})
      if(target.id==='b')builders++
      return prompt.includes('Your assigned role: REVIEWER.')?'REVIEW: PASS\nInitial check passed.\nREVIEW: BLOCK\nA final check failed.\n'+report():report()
    })
    try{await f.orchestrator.start(request);const run=await f.finish();expect(run.status).toBe('failed');expect(builders).toBe(0);expect(run.tasks[0].error).toContain('Review gate blocked')}finally{await f.cleanup()}
  })
  it.each(['plan','review'] as const)('does not mark a %s mission complete when its controller reports blocked',async intent=>{
    const f=await fixture(async(target,prompt)=>prompt.includes('Act as the controller')?JSON.stringify({tasks:[task('inspect','a',[],intent==='plan'?'scout':'reviewer')]}):target.id==='coordinator'?report('blocked'):'REVIEW: PASS\n'+report())
    try{await f.orchestrator.start({...request,intent});expect((await f.finish()).status).toBe('failed')}finally{await f.cleanup()}
  })
  it('propagates dependency failures through plans listed in reverse dependency order',async()=>{
    const f=await fixture(async(target,_prompt,readOnly)=>target.id==='coordinator'&&readOnly?JSON.stringify({tasks:[task('last','b',['middle']),task('middle','b',['first']),task('first')]}):report('blocked'))
    try{await f.orchestrator.start(request);const run=await f.finish();expect(run.status).toBe('failed');expect(run.tasks.every(task=>task.status==='failed')).toBe(true)}finally{await f.cleanup()}
  })
  it('redacts credentials inherited from the app environment as well as saved providers',async()=>{
    const directory=await mkdtemp(tmpdir()+'/swarm-inherited-secret-'),secret='fixture-inherited-secret-not-a-real-token'
    const savedPath=process.env.PATH,savedToken=process.env.SWARM_AUDIT_TOKEN,seen:string[]=[]
    const orchestrator=new Orchestrator({userData:directory,environment:()=>({}),skills:async()=>'',screenshot:async()=>Buffer.from(''),input:async()=>{},emit:run=>seen.push(JSON.stringify(run))})
    await writeFile(directory+'/codex',`#!${process.execPath}\nif(process.argv.at(-1).includes('Act as the controller'))console.log(${JSON.stringify(JSON.stringify({tasks:[task('build')]}))});else {console.log(process.env.SWARM_AUDIT_TOKEN);console.log(${JSON.stringify(report())})}`,{mode:0o755})
    process.env.PATH=directory+':'+savedPath;process.env.SWARM_AUDIT_TOKEN=secret
    try{
      const id=await orchestrator.start({...request,targets:[targets[0]]})
      await expect.poll(()=>orchestrator.current()?.status).toMatch(/^(completed|failed)$/)
      await orchestrator.history()
      expect(orchestrator.current()?.status).toBe('completed')
      expect(await readFile(directory+'/runs/'+id+'.json','utf8')).not.toContain(secret)
      expect(seen.every(snapshot=>!snapshot.includes(secret))).toBe(true)
    }finally{await orchestrator.dispose();process.env.PATH=savedPath;if(savedToken===undefined)delete process.env.SWARM_AUDIT_TOKEN;else process.env.SWARM_AUDIT_TOKEN=savedToken;await rm(directory,{recursive:true,force:true})}
  })
})
