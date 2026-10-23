import {test,expect,_electron as electron} from '@playwright/test'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import type {SwarmRun} from '../src/shared/bridge'

test('a typed request automatically plans, delegates to available agents, executes dependencies and verifies the result',async()=>{
  const home=await mkdtemp(join(tmpdir(),'swarm-tasking-delegation-'))
  const bin=join(home,'bin'),project=join(home,'project')
  await mkdir(bin);await mkdir(project)
  const executable=join(bin,'codex')
  // Only the external model is replaced. The composer, bridge, IPC, scheduler,
  // process spawning, file effects, result checks and history run normally.
  await writeFile(executable,`#!${process.execPath}
const fs=require('node:fs');
const prompt=process.argv.at(-1)||'';
const result={outcome:'completed',files:[],evidence:[],tests:[],limitations:[],remainingWork:[]};
const record=event=>fs.appendFileSync('execution.jsonl',JSON.stringify({event,at:Date.now()})+'\\n');
if(prompt.includes('FAIL-CONNECTION')){console.error('ERROR: Selected model is unavailable. Configure another model.');console.error('Warning: unrelated CLI diagnostic noise.\\n'.repeat(100));process.exit(1)}
if(prompt.includes('Act as the controller')){
  const targets=JSON.parse(prompt.match(/Available targets: (.+?)\\. Assign/)[1]);
  if(targets.length!==2||targets.some(target=>target.harness!=='codex'))throw Error('Unsupported or unavailable targets reached planning');
  if(!prompt.includes('grey@example.com')||!prompt.includes('@astryxdesign/core')||!prompt.includes('\\n  preserve this indentation'))throw Error('User brief changed');
  record('planned');
  console.log(JSON.stringify({tasks:[
    {id:'alpha',title:'Build alpha artifact',role:'builder',targetId:targets[0].id,prompt:'Write alpha.txt with ALPHA',resources:['alpha.txt'],dependsOn:[]},
    {id:'beta',title:'Build beta artifact',role:'builder',targetId:targets[1].id,prompt:'Write beta.txt with BETA',resources:['beta.txt'],dependsOn:[]},
    {id:'review',title:'Review acceptance artifacts',role:'reviewer',targetId:targets[0].id,prompt:'Read alpha.txt and beta.txt and verify their exact contents',resources:['alpha.txt','beta.txt'],dependsOn:['alpha','beta']}
  ]}));
}else if(prompt.includes('Your assigned scope')){
  if(prompt.includes('Your assigned role: BUILDER.')){
    const alpha=prompt.includes('assigned scope: Write alpha.txt');
    const name=alpha?'alpha':'beta';record(name+' start');
    setTimeout(()=>{fs.writeFileSync(name+'.txt',name.toUpperCase());result.files=[name+'.txt'];result.evidence=['Read back '+fs.readFileSync(name+'.txt','utf8')];record(name+' end');console.log('TASK_RESULT: '+JSON.stringify(result))},250);
  }else{
    if(fs.readFileSync('alpha.txt','utf8')!=='ALPHA'||fs.readFileSync('beta.txt','utf8')!=='BETA')throw Error('Dependency acceptance failed');
    if(!prompt.includes('Read back ALPHA')||!prompt.includes('Read back BETA'))throw Error('Dependency reports were not passed to reviewer');
    record('review');result.evidence=['Both files checked from disk'];console.log('REVIEW: PASS\\nTASK_RESULT: '+JSON.stringify(result));
  }
}else if(prompt.startsWith('You are the controller for a ')){
  if(fs.readFileSync('alpha.txt','utf8')!=='ALPHA'||fs.readFileSync('beta.txt','utf8')!=='BETA')throw Error('Integration acceptance failed');
  record('integrated');result.evidence=['Controller independently reread both files'];console.log('Verified the requested artifacts.\\nTASK_RESULT: '+JSON.stringify(result));
}else if(process.argv.includes('--version'))console.log('codex fixture 1.0');
else throw Error('Unexpected fixture invocation');
`,{mode:0o755})
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),PATH:`${bin}:${process.env.PATH??''}`,SWARM_TEST_USER_DATA:home}
  delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE?{executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  const page=await app.firstWindow(),errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  try{
    await app.evaluate(({ipcMain},path)=>{
      ipcMain.removeHandler('providers:scan');ipcMain.handle('providers:scan',()=>({providers:[{id:'codex',name:'Fixture account',kind:'subscription',env:'',detail:'Local fixture',fingerprint:'hidden',agents:['codex']}],agents:[{command:'codex',label:'Codex CLI',path}],scannedAt:Date.now()}))
      ipcMain.removeHandler('providers:models');ipcMain.handle('providers:models',()=>[])
    },executable)
    await page.evaluate(project=>{
      const agents=[{preset:'codex',task:'',custom:''},{preset:'codex',task:'',custom:''},{preset:'cline',task:'',custom:''},{preset:'aider',task:'',custom:''}]
      const current={name:'Delegation fixture',path:project,agents,updatedAt:1}
      localStorage.setItem('swarm.v1.projects',JSON.stringify({completed:true,current,recent:[current]}))
      localStorage.setItem('swarm.v1.preferences',JSON.stringify({startup:'project',startupVersion:1,inspector:true}))
      localStorage.setItem('swarm.v1.automation',JSON.stringify({coordinator:'codex',model:'',concurrency:2,retries:1,timeoutMinutes:1}))
    },project)
    await page.reload()
    const composer=page.getByRole('region',{name:'Task composer'})
    await expect(composer.getByRole('button',{name:'Configure orchestrator',exact:true})).toBeVisible()
    await expect(composer.getByRole('button',{name:'All agents',exact:true})).toHaveAttribute('aria-pressed','true')
    const brief='Create alpha and beta acceptance artifacts for grey@example.com using @astryxdesign/core.\n  preserve this indentation'
    await composer.getByRole('textbox',{name:'Task instructions'}).fill(brief)
    await expect(composer.getByRole('button',{name:'Run task',exact:true})).toBeEnabled()
    await composer.getByRole('button',{name:'Run task',exact:true}).click()
    await expect.poll(async()=>{
      const run=await page.evaluate(()=>window.swarm!.runs.current())
      return run&&['completed','failed','cancelled'].includes(run.status)?run:null
    },{timeout:20000}).toMatchObject({status:'completed'})
    const run=(await page.evaluate(()=>window.swarm!.runs.current()))!
    expect(run.prompt).toBe(brief)
    expect(run.tasks.map(task=>[task.role,task.status])).toEqual([['builder','completed'],['builder','completed'],['reviewer','completed']])
    expect(run.tasks[0].targetId).not.toBe(run.tasks[1].targetId)
    expect(run.tasks[2].dependsOn).toEqual(['alpha','beta'])
    expect(run.result?.evidence).toEqual(['Controller independently reread both files'])
    expect(await readFile(join(project,'alpha.txt'),'utf8')).toBe('ALPHA')
    expect(await readFile(join(project,'beta.txt'),'utf8')).toBe('BETA')
    const events=(await readFile(join(project,'execution.jsonl'),'utf8')).trim().split('\n').map(line=>JSON.parse(line).event as string)
    expect(events[0]).toBe('planned');expect(events.at(-1)).toBe('integrated')
    expect(events.indexOf('alpha start')).toBeLessThan(events.indexOf('beta end'))
    expect(events.indexOf('beta start')).toBeLessThan(events.indexOf('alpha end'))
    expect(events.indexOf('review')).toBeGreaterThan(events.indexOf('alpha end'))
    expect(events.indexOf('review')).toBeGreaterThan(events.indexOf('beta end'))
    await expect(page.getByLabel('Review acceptance artifacts assignment',{exact:true})).toBeVisible()
    await expect.poll(async()=>JSON.parse(await readFile(join(home,'runs',run.id+'.json'),'utf8')) as SwarmRun).toMatchObject({status:'completed',result:{outcome:'completed'}})
    await mkdir('docs/orchestration-audit-2026-10-21',{recursive:true})
    await page.screenshot({path:'docs/orchestration-audit-2026-10-21/delegation.png'})
    await composer.getByRole('textbox',{name:'Task instructions'}).fill('FAIL-CONNECTION')
    await composer.getByRole('button',{name:'Run task',exact:true}).click()
    await expect(composer.getByRole('alert')).toContainText('Selected model is unavailable. Configure another model.')
    const failed=(await page.evaluate(()=>window.swarm!.runs.current()))!
    expect(failed.status).toBe('failed');expect(failed.tasks).toEqual([])
    expect(errors).toEqual([])
  }finally{await app.close();await rm(home,{recursive:true,force:true})}
})
