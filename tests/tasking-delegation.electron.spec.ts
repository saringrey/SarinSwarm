import {test,expect,_electron as electron} from '@playwright/test'
import {mkdir,mkdtemp,readdir,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import type {SwarmRun} from '../src/shared/bridge'

for (const harness of ['codex','claude']) test(`${harness}: a typed request automatically delegates and verifies real file effects`,async()=>{
  const home=await mkdtemp(join(tmpdir(),'swarm-tasking-delegation-'))
  const bin=join(home,'bin'),project=join(home,'project')
  await mkdir(bin);await mkdir(project)
  const executable=join(bin,harness)
  // Only the external model is replaced. The composer, bridge, IPC, scheduler,
  // process spawning, file effects, result checks and history run normally.
  await writeFile(executable,`#!${process.execPath}
const fs=require('node:fs');
const harness=${JSON.stringify(harness)};
const respond=text=>{
  if(harness==='claude'){
    console.log(JSON.stringify({type:'assistant',message:{content:[{type:'text',text}]}}));
    const line=JSON.stringify({type:'result',subtype:'success',result:text});
    process.stdout.write(line.slice(0,17));setTimeout(()=>process.stdout.write(line.slice(17)),10);
  }else console.log(text);
};
const prompt=process.argv.at(-1)||'';
const result={outcome:'completed',files:[],evidence:[],tests:[],limitations:[],remainingWork:[]};
const record=event=>fs.appendFileSync('execution.jsonl',JSON.stringify({event,at:Date.now()})+'\\n');
if(prompt.includes('FAIL-PERMISSION')){console.log(JSON.stringify({type:'result',subtype:'success',result:'Unable to run the requested tool.',permission_denials:[{tool_name:'Bash'}]}));process.exit(0)}
if(prompt.includes('FAIL-CONNECTION')){console.error('ERROR: Selected model is unavailable. Configure another model.');console.error('Warning: unrelated CLI diagnostic noise.\\n'.repeat(100));process.exit(1)}
if(prompt.includes('What does this project do?')){
  if(process.argv[process.argv.indexOf('--sandbox')+1]!=='read-only')throw Error('Inspection was granted write access');
  if(prompt.includes('Act as the controller')){
    const targets=JSON.parse(prompt.match(/Available targets: (.+?)\\. Assign/)[1]);
    respond(JSON.stringify({tasks:[{id:'inspect',title:'Inspect the project',role:'scout',targetId:targets[0].id,prompt:'Summarize the project',dependsOn:[]}]}));
  }else respond('This is a fixture project.');
}else if(prompt.includes('Act as the controller')){
  const targets=JSON.parse(prompt.match(/Available targets: (.+?)\\. Assign/)[1]);
  if(targets.length!==(harness==='codex'?3:2)||targets.some(target=>target.harness!==harness))throw Error('Unsupported or unavailable targets reached planning');
  if(!prompt.includes('grey@example.com')||!prompt.includes('@astryxdesign/core')||!prompt.includes('\\n  preserve this indentation'))throw Error('User brief changed');
  record('planned');
  respond(JSON.stringify({tasks:[
    {id:'alpha',title:'Build alpha artifact',role:'builder',targetId:targets[0].id,prompt:'Write alpha.txt with ALPHA',resources:['alpha.txt'],dependsOn:[]},
    {id:'beta',title:'Build beta artifact',role:'builder',targetId:targets[1].id,prompt:'Write beta.txt with BETA',resources:['beta.txt'],dependsOn:[]},
    {id:'review',title:'Review acceptance artifacts',role:'reviewer',targetId:targets[0].id,prompt:'Read alpha.txt and beta.txt and verify their exact contents',resources:['alpha.txt','beta.txt'],dependsOn:['alpha','beta']}
  ]}));
}else if(prompt.includes('Your assigned scope')){
  if(prompt.includes('Your assigned role: BUILDER.')){
    const alpha=prompt.includes('assigned scope: Write alpha.txt');
    const name=alpha?'alpha':'beta';record(name+' start');
    if(harness==='claude')console.log(JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',name:'Write',input:{private:'not displayed'}}]}}));
    setTimeout(()=>{fs.writeFileSync(name+'.txt',name.toUpperCase());result.files=[name+'.txt'];result.evidence=['Read back '+fs.readFileSync(name+'.txt','utf8')];record(name+' end');respond('TASK_RESULT: '+JSON.stringify(result))},250);
  }else{
    if(fs.readFileSync('alpha.txt','utf8')!=='ALPHA'||fs.readFileSync('beta.txt','utf8')!=='BETA')throw Error('Dependency acceptance failed');
    if(!prompt.includes('Read back ALPHA')||!prompt.includes('Read back BETA'))throw Error('Dependency reports were not passed to reviewer');
    record('review');result.evidence=['Both files checked from disk'];respond('REVIEW: PASS\\nTASK_RESULT: '+JSON.stringify(result));
  }
}else if(prompt.startsWith('You are the controller for a ')){
  if(fs.readFileSync('alpha.txt','utf8')!=='ALPHA'||fs.readFileSync('beta.txt','utf8')!=='BETA')throw Error('Integration acceptance failed');
  record('integrated');result.evidence=['Controller independently reread both files'];respond('Verified the requested artifacts.\\nTASK_RESULT: '+JSON.stringify(result));
}else if(process.argv.includes('auth'))console.log(JSON.stringify({loggedIn:true}));
else if(process.argv.includes('--version'))console.log('codex fixture 1.0');
else throw Error('Unexpected fixture invocation');
`,{mode:0o755})
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),PATH:`${bin}:${process.env.PATH??''}`,SWARM_TEST_USER_DATA:home}
  delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE?{executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  const page=await app.firstWindow(),errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  try{
    await app.evaluate(({ipcMain},{path,harness})=>{
      ipcMain.removeHandler('providers:scan');ipcMain.handle('providers:scan',()=>({providers:[{id:harness==='claude'?'anthropic':'codex',name:'Fixture account',kind:'subscription',env:'',detail:'Local fixture',fingerprint:'hidden',agents:[harness]}],agents:[{command:harness,label:harness==='claude'?'Claude Code':'Codex CLI',path}],scannedAt:Date.now()}))
      ipcMain.removeHandler('providers:models');ipcMain.handle('providers:models',()=>[])
    },{path:executable,harness})
    await page.evaluate(({project,harness})=>{
      const agents=harness==='codex'?[]:[{preset:harness,task:'',custom:''},{preset:harness,task:'',custom:''},{preset:'cline',task:'',custom:''},{preset:'aider',task:'',custom:''}]
      const current={name:'Delegation fixture',path:project,agents,updatedAt:1}
      localStorage.setItem('swarm.v1.projects',JSON.stringify({completed:true,current,recent:[current]}))
      localStorage.setItem('swarm.v1.preferences',JSON.stringify({startup:'project',startupVersion:1,inspector:true}))
      if(harness==='claude')localStorage.setItem('swarm.v1.automation',JSON.stringify({coordinator:harness,model:'',concurrency:2,retries:1,timeoutMinutes:1}))
    },{project,harness})
    await page.reload()
    const composer=page.getByRole('region',{name:'Task composer'})
    await expect(composer.getByRole('combobox',{name:'Orchestrator',exact:true})).toContainText(harness==='codex'?'Codex CLI · default':'Claude Code · default')
    const firstLine='Create alpha and beta acceptance artifacts for grey@example.com using @astryxdesign/core.'
    const brief=firstLine+'\n  preserve this indentation'
    const box=composer.getByRole('textbox',{name:'Task instructions'})
    await expect(composer.getByRole('textbox')).toHaveCount(1)
    await box.fill(firstLine)
    await box.press('End')
    await box.press('Shift+Enter')
    await box.pressSequentially('  preserve this indentation')
    await expect(box).toHaveValue(brief)
    expect(await page.evaluate(()=>window.swarm!.runs.current())).toBeNull()
    await expect(composer.getByRole('button',{name:'Run task',exact:true})).toBeEnabled()
    await box.press('Enter')
    await expect.poll(async()=>{
      const run=await page.evaluate(()=>window.swarm!.runs.current())
      return run&&['completed','failed','cancelled'].includes(run.status)?run:null
    },{timeout:20000}).toMatchObject({status:'completed'})
    const run=(await page.evaluate(()=>window.swarm!.runs.current()))!
    expect(run.prompt).toContain(brief)
    expect(run.intent).toBe('build')
    if(harness==='claude')expect(run.tasks[0].output).toContain('[Tool: Write]')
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
    if(harness==='claude')await expect(page.getByLabel('Review acceptance artifacts assignment',{exact:true})).toBeVisible()
    await expect.poll(async()=>JSON.parse(await readFile(join(home,'runs',run.id+'.json'),'utf8')) as SwarmRun).toMatchObject({status:'completed',result:{outcome:'completed'}})
    if(harness==='codex'){
      const files=await readdir(project)
      await box.fill('What does this project do?')
      await box.press('Enter')
      await expect.poll(()=>page.evaluate(()=>window.swarm!.runs.current())).toMatchObject({
        status:'completed',intent:'plan',prompt:'What does this project do?',summary:'This is a fixture project.'
      })
      expect(await readdir(project)).toEqual(files)
    }
    await composer.getByRole('textbox',{name:'Task instructions'}).fill('FAIL-CONNECTION')
    await composer.getByRole('button',{name:'Run task',exact:true}).click()
    await expect(composer.getByRole('alert')).toContainText('Selected model is unavailable. Configure another model.')
    const failed=(await page.evaluate(()=>window.swarm!.runs.current()))!
    expect(failed.status).toBe('failed');expect(failed.tasks).toEqual([])
    if(harness==='claude'){
      await composer.getByRole('textbox',{name:'Task instructions'}).fill('FAIL-PERMISSION')
      await composer.getByRole('button',{name:'Run task',exact:true}).click()
      await expect(composer.getByRole('alert')).toContainText('tool permission was denied')
      expect((await page.evaluate(()=>window.swarm!.runs.current()))?.status).toBe('failed')
    }
    expect(errors).toEqual([])
  }finally{await app.close();await rm(home,{recursive:true,force:true})}
})
