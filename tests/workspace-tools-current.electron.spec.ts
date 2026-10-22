import {test,expect,_electron as electron} from '@playwright/test'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'

test('workspace commands, persisted limits, explicit recovery, review and diagnostics are reachable',async()=>{
  const folder=await mkdtemp(tmpdir()+'/swarm-tools-')
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:folder}
  delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch({...(process.env.SWARM_PACKAGED_EXECUTABLE ? {executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[]} : {args:['out/main/index.js']}),env})
  const page=await app.firstWindow(),errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  try {
    await page.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    await page.keyboard.press('Meta+Shift+p')
    const palette=page.getByRole('dialog',{name:'Workspace commands'})
    await expect(palette).toBeVisible()
    await palette.getByRole('combobox').fill('Resource usage')
    await page.getByRole('option',{name:/Resource usage and run limits/}).click()
    const tools=page.getByRole('dialog',{name:'Workspace tools',exact:true})
    await expect(tools.getByRole('heading',{name:'Execution limits'})).toBeVisible()
    const cap=tools.getByRole('spinbutton',{name:'Maximum concurrent run workers'})
    await cap.fill('2')
    await tools.getByRole('button',{name:'Save execution limits'}).click()
    await expect(tools.getByText('Execution limits saved.',{exact:true})).toBeVisible()
    expect(await page.evaluate(async()=>(await window.swarm!.runtime.snapshot()).limits.maxConcurrentAgents)).toBe(2)
    await expect(tools.getByText('Not reported',{exact:true}).first()).toBeVisible()
    await tools.getByRole('button',{name:'Close workspace tools'}).click()
    await page.reload()
    expect(await page.evaluate(async()=>(await window.swarm!.runtime.snapshot()).limits.maxConcurrentAgents)).toBe(2)
    await page.getByRole('button',{name:'Skip to Workspace',exact:true}).click()

    // These IPC fixtures exercise renderer decisions; disposable-project backend tests verify the real mutations.
    await app.evaluate(({ipcMain,BrowserWindow})=>{
      const run={id:'fixture-run',prompt:'Saved workspace improvement',status:'cancelled',startedAt:1,cwd:'/fixture/project',summary:'',targets:[{id:'worker',name:'Worker'}],tasks:[{id:'done',title:'Completed foundation',role:'builder',targetId:'worker',prompt:'foundation',dependsOn:[],status:'completed',output:'',attempts:1,result:{outcome:'completed',files:['example.ts'],evidence:['Foundation retained'],tests:['foundation check passed'],limitations:[],remainingWork:[]}},{id:'remaining',title:'Finish selected work',role:'reviewer',targetId:'worker',prompt:'review',dependsOn:['done'],status:'cancelled',output:'',attempts:1}]}
      let recoveries=[{id:'fixture-run',interruptedAt:1,run,request:{},resumableTaskIds:['remaining'],state:'pending',processIds:[],liveProcessIds:[]}]
      const report={runId:run.id,cwd:run.cwd,baselineAt:1,revision:'review-1',files:[{path:'example.ts',status:'M',revision:'file-1',diff:'-old\n+fresh spring',taskIds:['done'],overlap:false,canRollback:true}],tasks:[{id:'done',title:'Completed foundation',targetId:'worker',tests:['foundation check passed'],evidence:['Foundation retained'],limitations:[]}],limitations:[]}
      const replace=(channel:string,handler:(...args:any[])=>any)=>{ipcMain.removeHandler(channel);ipcMain.handle(channel,handler)}
      replace('runs:recovery',()=>recoveries)
      replace('runs:recover',(_event,id,ids)=>{if(id!=='fixture-run'||JSON.stringify(ids)!=='["remaining"]')throw Error('Incorrect recovery subset');recoveries=[];return 'new-recovered-run'})
      replace('runs:history',()=>[run])
      replace('changes:capture',()=>report)
      replace('changes:apply',(_event,request)=>{if(request.action!=='accept'||JSON.stringify(request.paths)!=='["example.ts"]'||request.revision!=='review-1')throw Error('Incorrect reviewed selection');return {...report,revision:'review-2',files:[]}})
      replace('providers:diagnostics',()=>[{id:'fixture-provider',kind:'authentication',severity:'warning',title:'Fixture access needs testing',detail:'Configuration is present; access has not been checked.',fix:'Test the connection or repair it in Settings.',providerId:'fixture',testable:true}])
      replace('providers:test',()=>({ok:false,status:'unverified',summary:'No generation requested; fixture access is unverified.',checkedAt:1,models:[]}))
      BrowserWindow.getAllWindows()[0].webContents.send('runs:change',{...run,status:'running',tasks:run.tasks.map(task=>task.id==='remaining'?{...task,status:'running'}:task)})
    })
    await expect(page.getByRole('button',{name:'Expand & steer',exact:true})).toBeVisible()
    await page.getByRole('button',{name:'Expand & steer',exact:true}).click()
    await expect(page.getByRole('textbox',{name:'Task instructions'})).toBeVisible()
    await page.getByRole('button',{name:'Workspace tools',exact:true}).click()
    const section=tools.getByRole('navigation',{name:'Workspace tools sections'})
    await section.getByText('Recovery',{exact:true}).click()
    await expect(tools.getByRole('checkbox',{name:'Completed foundation'})).toBeDisabled()
    await tools.getByRole('checkbox',{name:'Finish selected work'}).check()
    await tools.getByRole('button',{name:'Resume 1 selected tasks',exact:true}).click()
    await expect(tools.getByRole('group',{name:'Confirm recovery choice'})).toBeVisible()
    await tools.getByRole('button',{name:'Confirm resume selected tasks',exact:true}).click()
    await expect(tools.getByText('No interrupted runs need a recovery decision.',{exact:true})).toBeVisible()
    await section.getByText('Changes',{exact:true}).click()
    await expect(tools.getByLabel('Diff for example.ts')).toContainText('fresh spring')
    await tools.getByRole('checkbox',{name:'example.ts',exact:true}).check()
    await tools.getByRole('button',{name:'Roll back selected files',exact:true}).click()
    await expect(tools.getByRole('group',{name:'Confirm file rollback'})).toBeVisible()
    await tools.getByRole('button',{name:'Cancel rollback',exact:true}).click()
    await tools.getByRole('button',{name:'Stage 1 selected changes',exact:true}).click()
    await expect(tools.getByText('Selected changes staged. No commit was created.',{exact:true})).toBeVisible()
    await section.getByText('Connections',{exact:true}).click()
    await tools.getByRole('button',{name:'Test fixture',exact:true}).click()
    await expect(tools.getByText('No generation requested; fixture access is unverified.',{exact:true})).toBeVisible()
    await tools.getByRole('button',{name:'Repair connections in Settings',exact:true}).click()
    await expect(tools).not.toBeVisible()
    await expect(page.getByRole('dialog',{name:'Settings'})).toBeVisible()
    expect(errors).toEqual([])
  } finally {await app.close();await rm(folder,{recursive:true,force:true})}
})
