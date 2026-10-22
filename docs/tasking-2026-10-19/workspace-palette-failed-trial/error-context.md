# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: workspace-tools-current.electron.spec.ts >> workspace commands, persisted limits, explicit recovery, review and diagnostics are reachable
- Location: tests/workspace-tools-current.electron.spec.ts:5:1

# Error details

```
TimeoutError: locator.click: Timeout 30000ms exceeded.
Call log:
  - waiting for getByRole('option', { name: /Resource usage and run limits/ })
    - locator resolved to <div role="option" id="_r_7d_-item-0" aria-selected="false" data-value="tools:Resources" class="astryx-command-palette-item x78zum5 x6s0dn4 x1txdalj xh8yej3 xrrkdod xce4md1 xx3sua9 x9ynric xcr08ib x1tgivj0 xc342km xng3xce x1ypdohk x16khyan x1yc453h x1a2a7pz x87ps6o xjbqb8w x1anq1lc xoevpu5 xprvw0a">Resource usage and run limits</div>
  - attempting click action
    - waiting for element to be visible, enabled and stable
    - element is not stable
  - retrying click action
    - waiting for element to be visible, enabled and stable
  - element was detached from the DOM, retrying

```

# Test source

```ts
  1  | import {test,expect,_electron as electron} from '@playwright/test'
  2  | import {mkdtemp,rm} from 'node:fs/promises'
  3  | import {tmpdir} from 'node:os'
  4  | 
  5  | test('workspace commands, persisted limits, explicit recovery, review and diagnostics are reachable',async()=>{
  6  |   const folder=await mkdtemp(tmpdir()+'/swarm-tools-')
  7  |   const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:folder}
  8  |   delete env.ELECTRON_RUN_AS_NODE
  9  |   const app=await electron.launch({...(process.env.SWARM_PACKAGED_EXECUTABLE ? {executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[]} : {args:['out/main/index.js']}),env})
  10 |   const page=await app.firstWindow(),errors:string[]=[]
  11 |   page.on('pageerror',error=>errors.push(error.message))
  12 |   try {
  13 |     await page.getByRole('button',{name:'Close launchpad',exact:true}).click()
  14 |     await page.keyboard.press('Meta+Shift+p')
  15 |     const palette=page.getByRole('dialog',{name:'Workspace commands'})
  16 |     await expect(palette).toBeVisible()
  17 |     await palette.getByRole('combobox').fill('Resource usage')
> 18 |     await page.getByRole('option',{name:/Resource usage and run limits/}).click()
     |                                                                           ^ TimeoutError: locator.click: Timeout 30000ms exceeded.
  19 |     const tools=page.getByRole('dialog',{name:'Workspace tools',exact:true})
  20 |     await expect(tools.getByRole('heading',{name:'Execution limits'})).toBeVisible()
  21 |     const cap=tools.getByRole('spinbutton',{name:'Maximum concurrent run workers'})
  22 |     await cap.fill('2')
  23 |     await tools.getByRole('button',{name:'Save execution limits'}).click()
  24 |     await expect(tools.getByText('Execution limits saved.',{exact:true})).toBeVisible()
  25 |     expect(await page.evaluate(async()=>(await window.swarm!.runtime.snapshot()).limits.maxConcurrentAgents)).toBe(2)
  26 |     await expect(tools.getByText('Not reported',{exact:true}).first()).toBeVisible()
  27 |     await tools.getByRole('button',{name:'Close workspace tools'}).click()
  28 |     await page.reload()
  29 |     expect(await page.evaluate(async()=>(await window.swarm!.runtime.snapshot()).limits.maxConcurrentAgents)).toBe(2)
  30 |     await page.getByRole('button',{name:'Close launchpad',exact:true}).click()
  31 | 
  32 |     // These IPC fixtures exercise renderer decisions; disposable-project backend tests verify the real mutations.
  33 |     await app.evaluate(({ipcMain,BrowserWindow})=>{
  34 |       const run={id:'fixture-run',prompt:'Saved workspace improvement',status:'cancelled',startedAt:1,cwd:'/fixture/project',summary:'',targets:[{id:'worker',name:'Worker'}],tasks:[{id:'done',title:'Completed foundation',role:'builder',targetId:'worker',prompt:'foundation',dependsOn:[],status:'completed',output:'',attempts:1,result:{outcome:'completed',files:['example.ts'],evidence:['Foundation retained'],tests:['foundation check passed'],limitations:[],remainingWork:[]}},{id:'remaining',title:'Finish selected work',role:'reviewer',targetId:'worker',prompt:'review',dependsOn:['done'],status:'cancelled',output:'',attempts:1}]}
  35 |       let recoveries=[{id:'fixture-run',interruptedAt:1,run,request:{},resumableTaskIds:['remaining'],state:'pending',processIds:[],liveProcessIds:[]}]
  36 |       const report={runId:run.id,cwd:run.cwd,baselineAt:1,revision:'review-1',files:[{path:'example.ts',status:'M',revision:'file-1',diff:'-old\n+fresh spring',taskIds:['done'],overlap:false,canRollback:true}],tasks:[{id:'done',title:'Completed foundation',targetId:'worker',tests:['foundation check passed'],evidence:['Foundation retained'],limitations:[]}],limitations:[]}
  37 |       const replace=(channel:string,handler:(...args:any[])=>any)=>{ipcMain.removeHandler(channel);ipcMain.handle(channel,handler)}
  38 |       replace('runs:recovery',()=>recoveries)
  39 |       replace('runs:recover',(_event,id,ids)=>{if(id!=='fixture-run'||JSON.stringify(ids)!=='["remaining"]')throw Error('Incorrect recovery subset');recoveries=[];return 'new-recovered-run'})
  40 |       replace('runs:history',()=>[run])
  41 |       replace('changes:capture',()=>report)
  42 |       replace('changes:apply',(_event,request)=>{if(request.action!=='accept'||JSON.stringify(request.paths)!=='["example.ts"]'||request.revision!=='review-1')throw Error('Incorrect reviewed selection');return {...report,revision:'review-2',files:[]}})
  43 |       replace('providers:diagnostics',()=>[{id:'fixture-provider',kind:'authentication',severity:'warning',title:'Fixture access needs testing',detail:'Configuration is present; access has not been checked.',fix:'Test the connection or repair it in Settings.',providerId:'fixture',testable:true}])
  44 |       replace('providers:test',()=>({ok:false,status:'unverified',summary:'No generation requested; fixture access is unverified.',checkedAt:1,models:[]}))
  45 |       BrowserWindow.getAllWindows()[0].webContents.send('runs:change',{...run,status:'running',tasks:run.tasks.map(task=>task.id==='remaining'?{...task,status:'running'}:task)})
  46 |     })
  47 |     await expect(page.getByRole('button',{name:'Expand & steer',exact:true})).toBeVisible()
  48 |     await page.getByRole('button',{name:'Expand & steer',exact:true}).click()
  49 |     await expect(page.getByRole('textbox',{name:'Task instructions'})).toBeVisible()
  50 |     await page.getByRole('button',{name:'Workspace tools',exact:true}).click()
  51 |     const section=tools.getByRole('navigation',{name:'Workspace tools sections'})
  52 |     await section.getByText('Recovery',{exact:true}).click()
  53 |     await expect(tools.getByRole('checkbox',{name:'Completed foundation'})).toBeDisabled()
  54 |     await tools.getByRole('checkbox',{name:'Finish selected work'}).check()
  55 |     await tools.getByRole('button',{name:'Resume 1 selected tasks',exact:true}).click()
  56 |     await expect(tools.getByRole('group',{name:'Confirm recovery choice'})).toBeVisible()
  57 |     await tools.getByRole('button',{name:'Confirm resume selected tasks',exact:true}).click()
  58 |     await expect(tools.getByText('No interrupted runs need a recovery decision.',{exact:true})).toBeVisible()
  59 |     await section.getByText('Changes',{exact:true}).click()
  60 |     await expect(tools.getByLabel('Diff for example.ts')).toContainText('fresh spring')
  61 |     await tools.getByRole('checkbox',{name:'example.ts',exact:true}).check()
  62 |     await tools.getByRole('button',{name:'Roll back selected files',exact:true}).click()
  63 |     await expect(tools.getByRole('group',{name:'Confirm file rollback'})).toBeVisible()
  64 |     await tools.getByRole('button',{name:'Cancel rollback',exact:true}).click()
  65 |     await tools.getByRole('button',{name:'Stage 1 selected changes',exact:true}).click()
  66 |     await expect(tools.getByText('Selected changes staged. No commit was created.',{exact:true})).toBeVisible()
  67 |     await section.getByText('Connections',{exact:true}).click()
  68 |     await tools.getByRole('button',{name:'Test fixture',exact:true}).click()
  69 |     await expect(tools.getByText('No generation requested; fixture access is unverified.',{exact:true})).toBeVisible()
  70 |     await tools.getByRole('button',{name:'Repair connections in Settings',exact:true}).click()
  71 |     await expect(tools).not.toBeVisible()
  72 |     await expect(page.getByRole('dialog',{name:'Settings'})).toBeVisible()
  73 |     expect(errors).toEqual([])
  74 |   } finally {await app.close();await rm(folder,{recursive:true,force:true})}
  75 | })
  76 | 
```