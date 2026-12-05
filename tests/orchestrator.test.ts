import { describe, expect, it } from 'vitest'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { Orchestrator, parsePlan, runnerArguments } from '../src/main/orchestrator'
import type { RunRequest, RunRole, RunTarget, SwarmRun } from '../src/shared/bridge'
const targets: RunTarget[] = [{id:'a',name:'A',harness:'codex'},{id:'b',name:'B',harness:'opencode'}]
const task = (id: string,targetId = 'a',dependsOn: string[] = [],role: RunRole = 'builder') => ({id,targetId,dependsOn,role,title:id,prompt:`Implement ${id}`,resources:[`${id}.ts`]})
const verified = (report = 'Verified changes') => report+'\nTASK_RESULT: '+JSON.stringify({outcome:'completed',files:[],evidence:['Acceptance criteria checked.'],tests:[],limitations:[],remainingWork:[]})
const request: RunRequest = {prompt:'Build a feature',cwd:process.cwd(),coordinator:'codex',targets,providerIds:[],skillIds:[],concurrency:2,retries:1,timeoutMinutes:1}
describe('orchestration plans',() => {
  it('rejects cycles, unknown targets, missing dependencies and duplicate tasks',() => {
    for (const tasks of [[task('x','missing')],[task('x','a',['y'])],[task('x','a',['y']),task('y','b',['x'])],[task('x'),task('x')]]) expect(() => parsePlan(JSON.stringify({tasks}),targets)).toThrow()
    expect(parsePlan('```json\n'+JSON.stringify({tasks:[task('x'),task('y','b',['x'])]})+'\n```',targets)).toHaveLength(2)
  })
  it('requires a recognized worker role and rejects coordinator-only tasks',() => {
    expect(parsePlan(JSON.stringify({tasks:[task('scout','a',[],'scout'),task('review','b',['scout'],'reviewer')]}),targets).map(item => item.role)).toEqual(['scout','reviewer'])
    for (const role of [undefined,'controller','operator','Builder']) expect(() => parsePlan(JSON.stringify({tasks:[{...task('x'),role}]}),targets)).toThrow()
    expect(() => parsePlan(JSON.stringify({tasks:[task('visual-scout','desktop',[],'scout')]}),[...targets,{id:'desktop',name:'Preview',windowId:10}])).toThrow(/invalid task/)
  })
  it('keeps the coordinator as controller and preserves a read-only scout/reviewer contract',async () => {
    const seen: { target:string; prompt:string; readOnly:boolean }[] = []
    const f = await fixture(async (target,prompt,readOnly,_signal,output) => {
      seen.push({target:target.id,prompt,readOnly})
      if (target.id === 'coordinator' && readOnly) return JSON.stringify({tasks:[task('scout','a',[],'scout'),task('review','b',['scout'],'reviewer')]})
      if (target.id === 'coordinator') return verified('Integrated after review.')
      if (target.id === 'b') { output('REVIEW: PASS\\nAcceptance checks passed.'); return '' }
      return 'Repository map.'
    })
    try {
      await f.orchestrator.start({...request,intent:'build'})
      const result = await f.finished
      expect(result.status).toBe('completed')
      expect(seen[0].prompt).toContain('role')
      expect(seen.find(item => item.target === 'a')?.readOnly).toBe(true)
      expect(seen.find(item => item.target === 'b')?.readOnly).toBe(true)
      expect(seen.find(item => item.target === 'coordinator' && !item.readOnly)?.prompt).toContain('reviewer')
    } finally { await f.cleanup() }
  })
  it('lets the coordinator choose the kind of work when no intent is given',async () => {
    for (const [intent,expected] of [[undefined,'YOU DECIDE'],['build','MISSION INTENT: BUILD']] as const) {
      const coordinatorCalls: {prompt: string; readOnly: boolean}[] = []
      const f = await fixture(async (target,prompt,readOnly) => {
        if (target.id !== 'coordinator') return 'Repository map.'
        coordinatorCalls.push({prompt,readOnly})
        if (coordinatorCalls.length === 1) return JSON.stringify({tasks:[task('scout','a',[],'scout')]})
        return intent ? verified('Checked the workspace.') : 'Answered from the scout report.'
      })
      try {
        await f.orchestrator.start({...request,intent})
        expect(await f.finished).toMatchObject({status:'completed',intent:intent ?? 'plan'})
        expect(coordinatorCalls[0].prompt).toContain(expected)
        expect(coordinatorCalls[1].readOnly).toBe(intent === undefined)
      } finally { await f.cleanup() }
    }
  })
  it('blocks controller integration until reviewer explicitly passes',async () => {
    let integrated = false
    const f = await fixture(async (target,_prompt,readOnly) => {
      if (target.id === 'coordinator' && readOnly) return JSON.stringify({tasks:[task('build'),task('review','b',['build'],'reviewer')]})
      if (target.id === 'coordinator') { integrated = true; return 'Should not integrate.' }
      return target.id === 'b' ? 'Found an unsafe regression.' : verified('Implementation complete.')
    })
    try {
      await f.orchestrator.start(request)
      const result = await f.finished
      expect(result.status).toBe('failed')
      expect(result.error).toContain('Review gate blocked integration')
      expect(integrated).toBe(false)
    } finally { await f.cleanup() }
  })
  it('passes prompts as arguments and requires explicit custom templates',() => {
    const prompt = '$(touch /tmp/nope)\n`echo secrets`'
    expect(runnerArguments('codex',prompt,true).args.at(-1)).toBe(prompt)
    expect(runnerArguments('custom',prompt,false,'','',['worker','--prompt','{prompt}']).args).toEqual(['--prompt',prompt])
    expect(() => runnerArguments('custom',prompt,false,'','',['worker'])).toThrow()
  })
  it('runs Antigravity CLI in print mode with the chosen model',() => {
    const prompt = '-p $(touch /tmp/nope)'
    expect(runnerArguments('agy',prompt,false,'gemini-4-neon-high')).toEqual({command:'agy',args:['-p',prompt,'--model','gemini-4-neon-high']})
    expect(runnerArguments('agy',prompt).args).toEqual(['-p',prompt])
  })
  it.each(['agy','crush','aider','goose','cursor-agent','custom'])('rejects read-only assignments on %s while allowing writers',(harness)=>{
    const custom=['worker','--prompt','{prompt}']
    expect(()=>runnerArguments(harness,'Inspect files',true,'','',custom)).toThrow(/read-only/)
    expect(runnerArguments(harness,'Implement a change',false,'','',custom).command).toBe(harness==='custom'?'worker':harness)
  })
})
async function fixture(execute: NonNullable<ConstructorParameters<typeof Orchestrator>[0]['execute']>, services: Partial<ConstructorParameters<typeof Orchestrator>[0]> = {}) {
  const directory = await mkdtemp(tmpdir()+'/swarm-run-test-')
  let resolve!: (run: SwarmRun) => void
  const finished = new Promise<SwarmRun>(r => resolve=r)
  const orchestrator = new Orchestrator({userData:directory,environment:() => ({}),skills:async () => '',screenshot:async () => Buffer.from(''),input:async () => undefined,execute,...services,emit:run => {services.emit?.(run);if(['completed','failed','cancelled'].includes(run.status)) resolve(run)}})
  return {orchestrator,finished,directory,cleanup:async () => {await orchestrator.dispose();await orchestrator.history();await rm(directory,{recursive:true,force:true})}}
}
describe('parallel scheduling and supervision',() => {
  it('runs independent targets together, serializes the same target, then integrates',async () => {
    const running = new Set<string>(), events: string[] = []
    let parallel = false
    const f = await fixture(async (target,prompt,readOnly,_signal,output) => {
      if(readOnly) return JSON.stringify({tasks:[task('one'),task('two','b'),task('three','a',['one']),task('four','b',['one','two'])]})
      if(target.id === 'coordinator') {expect(running.size).toBe(0);events.push('integration');return verified()}
      expect(running.has(target.id)).toBe(false);running.add(target.id);parallel ||= running.size === 2
      const title = ['one','two','three','four'].find(value => prompt.includes(`assigned scope: Implement ${value}`))!;events.push(title+' start')
      await new Promise(r => setTimeout(r,15));output(title+' done');running.delete(target.id);events.push(title+' end');return verified(title+' done')
    })
    try {
      await f.orchestrator.start(request);const result = await f.finished
      expect(result.status).toBe('completed');expect(parallel).toBe(true)
      expect(events.indexOf('three start')).toBeGreaterThan(events.indexOf('one end'))
      expect(events.indexOf('four start')).toBeGreaterThan(events.indexOf('two end'))
      expect(events.at(-1)).toBe('integration');expect(result.summary).toContain('Verified changes')
    } finally {await f.cleanup()}
  })
  it('retries failures and blocks dependent work when retries are exhausted',async () => {
    let attempts=0,dependent=false,integrated=false
    const f = await fixture(async (target,prompt,readOnly) => {
      if(readOnly) return JSON.stringify({tasks:[task('broken'),task('dependent','b',['broken'])]})
      if(target.id === 'coordinator') integrated=true
      if(prompt.includes('Implement dependent')) dependent=true
      attempts++;throw Object.assign(new Error('worker failed'),{retryable:true})
    })
    try {await f.orchestrator.start(request);const result=await f.finished;expect(result.status).toBe('failed');expect(attempts).toBe(2);expect(dependent).toBe(false);expect(integrated).toBe(false);expect(result.tasks.every(t=>t.status==='failed')).toBe(true)} finally {await f.cleanup()}
  })
  it('aborts planning and never dispatches cancelled assignments',async () => {
    let workers=0
    const f = await fixture(async (_target,_prompt,readOnly,signal) => {
      if(!readOnly) {workers++;return ''}
      await new Promise<void>((_resolve,reject) => signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));return ''
    })
    try {const id=await f.orchestrator.start(request);f.orchestrator.cancel(id);expect((await f.finished).status).toBe('cancelled');expect(workers).toBe(0)} finally {await f.cleanup()}
  })
})
describe('execution safety and recovery',() => {
  it.each(['completed','failed','cancelled'] as const)('clears stale ownership from a terminal %s report without changing its evidence',async(status)=>{
    const execute:NonNullable<ConstructorParameters<typeof Orchestrator>[0]['execute']>=async(target,_prompt,readOnly)=>target.id==='coordinator'&&readOnly?JSON.stringify({tasks:[task('one')]}):verified()
    const f=await fixture(execute)
    try{
      const id=await f.orchestrator.start(request);await f.finished;await f.orchestrator.history()
      const path=f.directory+'/runs/'+id+'.json', saved=JSON.parse(await readFile(path,'utf8')) as SwarmRun
      saved.status=status;saved.error='Saved terminal result.';saved.tasks[0].status=status;saved.tasks[0].ownsResources=true;saved.tasks[0].resourceKeys=['native-app:500'];saved.tasks[0].error='Native ownership cleanup failed.'
      await writeFile(path,JSON.stringify(saved))
      const another=new Orchestrator({userData:f.directory,environment:()=>({}),skills:async()=>'',screenshot:async()=>Buffer.from(''),input:async()=>undefined,emit:()=>undefined,execute})
      const recovered=(await another.history())[0]
      expect(recovered).toEqual({...saved,tasks:[{...saved.tasks[0],ownsResources:false}]})
      expect(JSON.parse(await readFile(path,'utf8'))).toEqual(recovered);expect(another.current()).toBeNull()
      await another.dispose()
    }finally{await f.cleanup()}
  })
  it.each(['planning','running','reviewing','paused','awaiting_approval'] as const)('recovers an interrupted %s report without stale ownership',async(status)=>{
    const execute:NonNullable<ConstructorParameters<typeof Orchestrator>[0]['execute']>=async(target,_prompt,readOnly)=>target.id==='coordinator'&&readOnly?JSON.stringify({tasks:[task('one')]}):verified()
    const f=await fixture(execute)
    try{
      const id=await f.orchestrator.start(request);await f.finished;await f.orchestrator.history()
      const path=f.directory+'/runs/'+id+'.json', saved=JSON.parse(await readFile(path,'utf8')) as SwarmRun
      saved.status=status;delete saved.endedAt
      saved.tasks=[{...saved.tasks[0],ownsResources:true},{...saved.tasks[0],id:'interrupted',status:status==='paused'?'paused':'running',output:'Saved work before interruption',ownsResources:true},{...saved.tasks[0],id:'queued',status:'queued',ownsResources:false}]
      await writeFile(path,JSON.stringify(saved))
      const another=new Orchestrator({userData:f.directory,environment:()=>({}),skills:async()=>'',screenshot:async()=>Buffer.from(''),input:async()=>undefined,emit:()=>undefined,execute})
      const recovered=(await another.history())[0]
      expect(recovered.status).toBe('cancelled');expect(recovered.endedAt).toBeTypeOf('number')
      expect(recovered.tasks.map(task=>task.status)).toEqual(['completed','cancelled','cancelled'])
      expect(recovered.tasks.every(task=>task.ownsResources===false)).toBe(true)
      expect(recovered.tasks[0].result).toEqual(saved.tasks[0].result);expect(recovered.tasks[1].output).toBe('Saved work before interruption')
      expect(recovered.events?.some(event=>event.type==='state'&&/interrupted/i.test(event.message))).toBe(true)
      expect(JSON.parse(await readFile(path,'utf8'))).toEqual(recovered)
      expect((await another.history())[0].events).toEqual(recovered.events);expect(another.current()).toBeNull()
      await another.dispose()
    }finally{await f.cleanup()}
  })
  it('requires approval for a planner-classified consequential task',async()=>{
    let workers=0
    const f=await fixture(async(target,_prompt,readOnly)=>{if(target.id==='coordinator')return readOnly?JSON.stringify({tasks:[{...task('one'),requiresApproval:true}]}):verified();workers++;return verified()})
    try{const id=await f.orchestrator.start(request);await expect.poll(()=>f.orchestrator.current()?.status).toBe('awaiting_approval');expect(workers).toBe(0);f.orchestrator.approve(id);expect((await f.finished).status).toBe('completed')}finally{await f.cleanup()}
  })
  it('redacts enabled-provider secrets across output chunks before display and history',async()=>{
    const secret='test-secret-12345', shortSecret='k-test', baseUrl='https://example.invalid', seen:string[]=[]
    const f=await fixture(async()=>'',{execute:undefined,environment:()=>({SWARM_API_KEY:secret,SWARM_TOKEN:shortSecret,SWARM_BASE_URL:baseUrl}),emit:run=>seen.push(JSON.stringify(run))})
    const savedPath=process.env.PATH, script=f.directory+'/codex', plan=JSON.stringify({tasks:[task('one')]})
    await writeFile(script,`#!/usr/bin/env node\nconst prompt=process.argv.at(-1);if(prompt.includes('Act as the controller'))console.log(${JSON.stringify(plan)});else if(prompt.includes('Your assigned scope')){process.stdout.write(process.env.SWARM_API_KEY.slice(0,8));setTimeout(()=>{process.stdout.write(process.env.SWARM_API_KEY.slice(8)+'\\n'+process.env.SWARM_TOKEN+'\\n'+process.env.SWARM_BASE_URL+'\\n');process.stderr.write(process.env.SWARM_API_KEY+'\\n');console.log(${JSON.stringify(verified())})},25)}else console.log(${JSON.stringify(verified())});\n`,{mode:0o755})
    process.env.PATH=f.directory+':'+savedPath
    try{const id=await f.orchestrator.start({...request,targets:[{id:'a',name:'Worker',harness:'codex'}]});expect((await f.finished).status).toBe('completed');const history=await readFile(f.directory+'/runs/'+id+'.json','utf8');expect(history).not.toContain(secret);expect(history).not.toContain(shortSecret);expect(history).toContain(baseUrl);expect(seen.every(value=>!value.includes(secret)&&!value.includes(shortSecret))).toBe(true);expect(history).toContain('[redacted]')}finally{process.env.PATH=savedPath;await f.cleanup()}
  })
  it('rejects unsafe file ownership paths before dispatch',() => {
    for (const resources of [['../outside'],['/tmp/file'],['a/../../b'],[42],['src/*.ts']]) {
      expect(() => parsePlan(JSON.stringify({tasks:[{...task('one'),resources}]}),targets)).toThrow(/resource/i)
    }
  })
  it('serializes overlapping file scopes across different targets',async () => {
    let running = 0, maximum = 0
    const f = await fixture(async (target,_prompt,readOnly) => {
      if(target.id === 'coordinator') return readOnly ? JSON.stringify({tasks:[{...task('one'),resources:['src']},{...task('two','b'),resources:['src/main/a.ts']}]}) : verified()
      running++;maximum=Math.max(maximum,running);await new Promise(r=>setTimeout(r,15));running--;return verified()
    })
    try {await f.orchestrator.start(request);expect((await f.finished).status).toBe('completed');expect(maximum).toBe(1)} finally {await f.cleanup()}
  })
  it('requires structured verification instead of treating exit success as acceptance',async () => {
    const f = await fixture(async (target,_prompt,readOnly) => target.id === 'coordinator' && readOnly ? JSON.stringify({tasks:[task('one')]}) : 'Process succeeded but no checks were reported.')
    try {await f.orchestrator.start(request);const run=await f.finished;expect(run.status).toBe('failed');expect(run.tasks[0].result?.outcome).toBe('unverified');expect(run.tasks[0].output).toContain('no checks');expect(run.tasks[0].error).toContain('TASK_RESULT')} finally {await f.cleanup()}
  })
  it('holds approval before executing the real plan',async () => {
    let workers=0
    const f = await fixture(async (target,_prompt,readOnly) => {if(target.id==='coordinator') return readOnly ? JSON.stringify({tasks:[task('one')]}) : verified();workers++;return verified()})
    try {const id=await f.orchestrator.start({...request,reviewPlan:true});await expect.poll(()=>f.orchestrator.current()?.status).toBe('awaiting_approval');expect(workers).toBe(0);f.orchestrator.approve(id);expect((await f.finished).status).toBe('completed');expect(workers).toBe(1)} finally {await f.cleanup()}
  })
  it('prevents a paused queued task from dispatching until resumed',async () => {
    let workers=0
    const f = await fixture(async (target,_prompt,readOnly) => {if(target.id==='coordinator') return readOnly ? JSON.stringify({tasks:[task('one')]}) : verified();workers++;return verified()})
    try {const id=await f.orchestrator.start({...request,reviewPlan:true});await expect.poll(()=>f.orchestrator.current()?.status).toBe('awaiting_approval');f.orchestrator.pause(id,'one');f.orchestrator.approve(id);await new Promise(r=>setTimeout(r,20));expect(workers).toBe(0);expect(f.orchestrator.current()?.tasks[0].status).toBe('paused');f.orchestrator.resume(id,'one');expect((await f.finished).status).toBe('completed')} finally {await f.cleanup()}
  })
  it('keeps cancellation terminal when an in-flight worker returns late',async () => {
    let finishWorker!:()=>void
    const gate=new Promise<void>(resolve=>finishWorker=resolve)
    const f=await fixture(async (target,_prompt,readOnly)=>{if(target.id==='coordinator') return readOnly?JSON.stringify({tasks:[task('one')]}):verified();await gate;return verified()})
    try {const id=await f.orchestrator.start(request);await expect.poll(()=>f.orchestrator.current()?.tasks[0]?.status).toBe('running');f.orchestrator.cancel(id);finishWorker();await new Promise<void>(r=>setImmediate(r));expect(f.orchestrator.current()?.tasks[0].status).toBe('cancelled');await expect.poll(async()=>(await f.orchestrator.history())[0]?.endedAt).toBeTypeOf('number')} finally {finishWorker();await f.cleanup()}
  })
  it('locks sibling native windows by their real process resource',async () => {
    const nativeTargets:RunTarget[]=[{id:'a',name:'A',windowId:10},{id:'b',name:'B',windowId:11}]
    let running=0, maximum=0
    const f=await fixture(async (target,_prompt,readOnly)=>{
      if(target.id==='coordinator') return readOnly?JSON.stringify({tasks:[task('one'),task('two','b')]}):verified()
      await new Promise(r=>setTimeout(r,15));running--;return JSON.stringify({done:true,summary:'Observed required app state.',actions:[]})
    },{resources:()=>['native-app:500'],screenshot:async()=>{running++;maximum=Math.max(maximum,running);return Buffer.from('image')}})
    try {await f.orchestrator.start({...request,targets:nativeTargets});const run=await f.finished;expect(run.status).toBe('completed');expect(maximum).toBe(1);expect(run.tasks.every(t=>t.resourceKeys?.includes('native-app:500'))).toBe(true)} finally {await f.cleanup()}
  })
  it('never blindly retries a native action that failed after dispatch',async () => {
    let actions=0
    const f=await fixture(async(target,_prompt,readOnly)=>target.id==='coordinator'&&readOnly?JSON.stringify({tasks:[task('one')]}):JSON.stringify({done:false,summary:'Pressing a control.',actions:[{kind:'key',key:'Enter'}]}),{input:async()=>{actions++;throw new Error('Action completion is uncertain.')}})
    try {await f.orchestrator.start({...request,targets:[{id:'a',name:'App',windowId:10}]});const run=await f.finished;expect(run.status).toBe('failed');expect(actions).toBe(1);expect(run.tasks[0].attempts).toBe(1)} finally {await f.cleanup()}
  })
  it('reassigns a failed task and preserves its previous attempt',async () => {
    const f=await fixture(async(target,_prompt,readOnly)=>{if(target.id==='coordinator') return readOnly?JSON.stringify({tasks:[task('one')]}):verified();if(target.id==='a')throw new Error('Worker unavailable.');return verified()})
    try {const id=await f.orchestrator.start(request);expect((await f.finished).status).toBe('failed');await f.orchestrator.history();f.orchestrator.reassign(id,'one','b');await expect.poll(()=>f.orchestrator.current()?.status).toBe('completed');const one=f.orchestrator.current()!.tasks[0];expect(one.attemptsHistory?.map(a=>a.targetId)).toEqual(['a','b']);expect(one.attempts).toBe(2)} finally {await f.cleanup()}
  })
  it('reloads atomic completed reports in a new orchestrator instance',async () => {
    const execute:NonNullable<ConstructorParameters<typeof Orchestrator>[0]['execute']>=async(target,_prompt,readOnly)=>target.id==='coordinator'&&readOnly?JSON.stringify({tasks:[task('one')]}):verified()
    const f=await fixture(execute)
    try {const id=await f.orchestrator.start(request);await f.finished;const another=new Orchestrator({userData:f.directory,environment:()=>({}),skills:async()=>'',screenshot:async()=>Buffer.from(''),input:async()=>undefined,emit:()=>undefined,execute});const history=await another.history();expect(history[0].id).toBe(id);expect(history[0].status).toBe('completed');expect(history[0].events?.some(e=>e.type==='ownership')).toBe(true);expect(history[0].endedAt).toBeTypeOf('number');another.dispose()} finally {await f.cleanup()}
  })
  it('shares read scopes while a writer waits for those readers to finish',async () => {
    let readers=0, maximum=0, writerOverlapped=false
    const work=[{...task('read-a','a',[],'scout'),resources:['src']},{...task('read-b','b',[],'scout'),resources:['src/main']},{...task('write','c'),resources:['src/main/a.ts']}]
    const f=await fixture(async(target,_prompt,readOnly)=>{if(target.id==='coordinator')return readOnly?JSON.stringify({tasks:work}):verified();if(readOnly){readers++;maximum=Math.max(maximum,readers);await new Promise(r=>setTimeout(r,20));readers--}else writerOverlapped=readers>0;return verified()})
    try {await f.orchestrator.start({...request,concurrency:3,targets:[...targets,{id:'c',name:'C',harness:'codex'}]});expect((await f.finished).status).toBe('completed');expect(maximum).toBe(2);expect(writerOverlapped).toBe(false)}finally{await f.cleanup()}
  })
  it('serializes writers that did not declare a resource scope',async()=>{
    let running=0,maximum=0
    const f=await fixture(async(target,_prompt,readOnly)=>{if(target.id==='coordinator')return readOnly?JSON.stringify({tasks:[{...task('one'),resources:undefined},{...task('two','b'),resources:undefined}]}):verified();running++;maximum=Math.max(maximum,running);await new Promise(r=>setTimeout(r,15));running--;return verified()})
    try {await f.orchestrator.start(request);expect((await f.finished).status).toBe('completed');expect(maximum).toBe(1)}finally{await f.cleanup()}
  })
  it('releases an interrupted native drag before returning ownership',async()=>{
    const events:string[]=[]
    const f=await fixture(async(target,_prompt,readOnly)=>target.id==='coordinator'&&readOnly?JSON.stringify({tasks:[task('one')]}):JSON.stringify({done:false,summary:'Dragging.',actions:[{kind:'pointer',phase:'down',x:0.2,y:0.2},{kind:'key',key:'Enter'}]}),{input:async(request)=>{const action=request as {phase?:string;kind:string};events.push(action.phase??action.kind);if(action.kind==='key')throw new Error('Input failed.')},release:async()=>{events.push('release')}})
    try{await f.orchestrator.start({...request,targets:[{id:'a',name:'App',windowId:10}]});expect((await f.finished).status).toBe('failed');expect(events).toEqual(['down','key','up','release'])}finally{await f.cleanup()}
  })
  it('retains a failed native cleanup and recovers it before deliberate retry',async()=>{
    let canRelease=false
    const f=await fixture(async(target,_prompt,readOnly)=>target.id==='coordinator'?readOnly?JSON.stringify({tasks:[task('one')]}):verified():JSON.stringify({done:true,summary:'Observed complete.',actions:[]}),{release:async()=>{if(!canRelease)throw new Error('Permission unavailable.')}})
    try{const id=await f.orchestrator.start({...request,targets:[{id:'a',name:'App',windowId:10}]});expect((await f.finished).status).toBe('failed');await f.orchestrator.history();expect(f.orchestrator.current()?.tasks[0].ownsResources).toBe(true);canRelease=true;f.orchestrator.retry(id,'one');await expect.poll(()=>f.orchestrator.current()?.status).toBe('completed');expect(f.orchestrator.current()?.tasks[0].ownsResources).toBe(false)}finally{canRelease=true;await f.cleanup()}
  })
  it('surfaces report persistence failure in the run state',async()=>{
    const f=await fixture(async(target,_prompt,readOnly)=>target.id==='coordinator'&&readOnly?JSON.stringify({tasks:[task('one')]}):verified())
    try{await writeFile(f.directory+'/runs','not a directory');await f.orchestrator.start(request);const run=await f.finished;expect(run.persistenceError).toContain('Could not save execution history')}finally{await f.orchestrator.dispose();await rm(f.directory,{recursive:true,force:true})}
  })
  it('pauses a real worker process and waits for its close after cancellation',async()=>{
    if(process.platform==='win32')return
    const f=await fixture(async()=>'',{execute:undefined})
    const savedPath=process.env.PATH, script=f.directory+'/codex', counter=f.directory+'/counter'
    const plan=JSON.stringify({tasks:[task('one')]})
    await writeFile(script,`#!/usr/bin/env node\nconst fs=require('node:fs');const prompt=process.argv.at(-1);if(prompt.includes('Act as the controller')){console.log(${JSON.stringify(plan)})}else if(prompt.includes('Your assigned scope')){let count=0;const timer=setInterval(()=>fs.writeFileSync(${JSON.stringify(counter)},String(++count)),10);process.on('SIGTERM',()=>{clearInterval(timer);setTimeout(()=>process.exit(0),120)})}else console.log(${JSON.stringify(verified())});\n`,{mode:0o755})
    process.env.PATH=f.directory+':'+savedPath
    try{
      const id=await f.orchestrator.start({...request,targets:[{id:'a',name:'Real worker',harness:'codex'}]})
      await expect.poll(async()=>Number(await readFile(counter,'utf8').catch(()=>0))).toBeGreaterThan(1)
      f.orchestrator.pause(id,'one');await new Promise(r=>setTimeout(r,25));const stopped=await readFile(counter,'utf8');await new Promise(r=>setTimeout(r,40));expect(await readFile(counter,'utf8')).toBe(stopped)
      f.orchestrator.resume(id,'one');await expect.poll(async()=>Number(await readFile(counter,'utf8'))).toBeGreaterThan(Number(stopped))
      const drain=f.orchestrator.cancel(id);let drained=false;drain.then(()=>drained=true);await new Promise(r=>setTimeout(r,25));expect(drained).toBe(false);await expect(f.orchestrator.start(request)).rejects.toThrow(/still stopping/)
      await drain;expect(drained).toBe(true)
      await expect.poll(()=>f.orchestrator.current()?.endedAt).toBeTypeOf('number');expect(f.orchestrator.current()?.tasks[0].status).toBe('cancelled')
    }finally{process.env.PATH=savedPath;await f.cleanup()}
  })
})
