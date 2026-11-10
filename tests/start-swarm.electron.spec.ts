import {test,expect,_electron as electron} from '@playwright/test'
import {mkdir,mkdtemp,realpath,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

test('Start agents launches composed panes once; customization and sidebar tools persist',async()=>{
  const home=await mkdtemp(tmpdir()+'/swarm-start-')
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home};delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE ? {executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env}),page=await app.firstWindow()
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message))
  try {
    await page.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    const configured=await page.evaluate(home=>{
      const project={name:'Launch check',path:home,updatedAt:1,agents:[1,2].map(n=>({preset:'custom',task:'',custom:`printf 'SWARM-START-${n}:%s\\n' $$`}))}
      localStorage.setItem('swarm.v1.projects',JSON.stringify({completed:true,current:project,recent:[project]}))
      localStorage.setItem('swarm.v1.preferences',JSON.stringify({startup:'setup',startupVersion:1,navigation:'expanded',inspector:false,reducedMotion:false}))
      return project
    },home)
    await page.reload()
    const setup=page.getByRole('dialog',{name:'Launch Workspace',exact:true})
    await setup.getByRole('button',{name:'Customize agents',exact:true}).click()
    const start=setup.getByRole('button',{name:'Start agents',exact:true})
    await expect(start).toBeVisible()
    for(const number of [1,2])await expect(setup.getByRole('textbox',{name:`Agent ${number} command`,exact:true})).toHaveValue(configured.agents[number-1].custom)
    await page.evaluate(()=>{
      const state=window as typeof window & {launchOutput:string}
      state.launchOutput='';window.swarm!.pty.onData(event=>{state.launchOutput+=event.data})
    })
    await start.click()
    await expect(setup).toHaveCount(0)
    await expect(page.getByRole('button',{name:/^Agent [12] restart$/})).toHaveCount(2)
    const launches=()=>page.evaluate(()=>((window as typeof window & {launchOutput:string}).launchOutput.match(/SWARM-START-[12]:\d+/g) ?? []))
    await expect.poll(launches).toHaveLength(2)
    const first=await launches()
    await page.evaluate(()=>window.dispatchEvent(new Event('swarm:start')));await page.waitForTimeout(800)
    expect(await launches()).toEqual(first)
    const pane=page.getByRole('region',{name:'Agent 1 terminal',exact:true})
    await pane.getByRole('button',{name:'Agent 1 pane options',exact:true}).click()
    await page.getByRole('menuitem',{name:'Agent customization',exact:true}).click()
    const custom=page.getByRole('dialog',{name:'Agent 1 customization',exact:true})
    await custom.getByRole('textbox',{name:'Pane name',exact:true}).fill('Build agent')
    // Terminal details are folded away; text size is per-pane once it stops following the workspace.
    await custom.getByRole('button',{name:'Terminal details',exact:true}).click()
    await custom.getByRole('switch',{name:'Use workspace typography',exact:true}).uncheck()
    await custom.getByRole('spinbutton',{name:'Pane text size',exact:true}).fill('17')
    await custom.getByRole('switch',{name:'Collapse pane controls',exact:true}).check()
    await custom.getByRole('button',{name:'Save & apply',exact:true}).click()
    await expect(pane.getByRole('button',{name:'Agent 1 show controls',exact:true})).toBeVisible()
    await pane.getByRole('textbox',{name:'Terminal input',exact:true}).fill("printf 'CUSTOMIZATION-ALIVE\\n'")
    await pane.getByRole('textbox',{name:'Terminal input',exact:true}).press('Enter')
    await expect.poll(()=>page.evaluate(()=>(window as typeof window & {launchOutput:string}).launchOutput)).toContain('CUSTOMIZATION-ALIVE')
    const rail=page.getByRole('navigation',{name:'Agents',exact:true})
    await rail.getByRole('textbox',{name:'Project notes',exact:true}).fill('Project scratchpad survives reload')
    await rail.getByRole('button',{name:/^Now playing/}).click()
    await expect(rail.getByRole('button',{name:'Connect Spotify',exact:true})).toBeVisible()
    await expect(page.getByRole('region',{name:'Media deck',exact:true})).toHaveCount(0)
    // The display name lives in Settings → Account.
    await page.locator('[data-brand-actions]').getByRole('button',{name:'Settings',exact:true}).click()
    const account=page.getByRole('dialog',{name:'Settings',exact:true})
    await account.getByRole('button',{name:'Account',exact:true}).click()
    await account.getByRole('textbox',{name:'Display name',exact:true}).fill('Launch tester')
    await account.getByRole('button',{name:'Close settings',exact:true}).click()
    const settingsButton=rail.getByRole('button',{name:'Settings',exact:true}),settingsBox=(await settingsButton.boundingBox())!
    // Settings lives in the brand header above the wordmark, not at the foot of the rail.
    expect(settingsBox.y).toBeLessThan((await page.evaluate(()=>innerHeight))*.25)
    await settingsButton.click()
    const settings=page.getByRole('dialog',{name:'Settings',exact:true})
    await settings.getByRole('button',{name:'Skills',exact:true}).click()
    await expect(settings.getByText('sarinstokens',{exact:true})).toBeVisible()
    await settings.getByRole('button',{name:'Close settings',exact:true}).click()
    await page.getByRole('button',{name:'Add agent',exact:true}).click()
    await page.getByRole('menuitem',{name:'Mac Apps',exact:true}).click()
    await expect(page.getByRole('dialog',{name:'Open macOS app',exact:true}).getByRole('radio',{name:'Mac Apps',exact:true})).toBeChecked()
    await page.keyboard.press('Escape')
    await page.screenshot({path:'docs/start-swarm.png'})
    await page.reload()
    await setup.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('swarm.v1.automation') ?? '{}').displayName)).toBe('Launch tester')
    await expect(rail.getByRole('textbox',{name:'Project notes',exact:true})).toHaveValue('Project scratchpad survives reload')
    await expect(pane.getByRole('button',{name:'Agent 1 show controls',exact:true})).toBeVisible()
    await pane.getByRole('button',{name:'Agent 1 pane options',exact:true}).click()
    await page.getByRole('menuitem',{name:'Agent customization',exact:true}).click()
    await expect(custom.getByRole('textbox',{name:'Pane name',exact:true})).toHaveValue('Build agent')
    await custom.getByRole('button',{name:'Terminal details',exact:true}).click()
    await expect(custom.getByRole('spinbutton',{name:'Pane text size',exact:true})).toHaveValue('17')
    expect(errors).toEqual([])
  } finally {await app.close();await rm(home,{recursive:true,force:true})}
})


test('saved isolated agents launch in a plain project folder',async()=>{
  const home=await mkdtemp(join(tmpdir(),'swarm-plain-launch-'))
  const project=join(await realpath(home),'project')
  await mkdir(project)
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home}
  // Personal zsh startup can launch another CLI before the fixture command runs.
  env.ZDOTDIR=home
  delete env.ELECTRON_RUN_AS_NODE
  const executablePath=process.env.SWARM_PACKAGED_EXECUTABLE
  const app=await electron.launch(executablePath?{executablePath,args:[],env}:{args:['out/main/index.js'],env})
  try {
    const page=await app.firstWindow()
    await page.evaluate(path=>{
      const agents=[1,2].map(number=>({preset:'custom',task:'',isolated:true,custom:`printf 'PLAIN-%s:%s\\n' ${number} "$PWD"`}))
      const current={name:'Plain launch fixture',path,agents,updatedAt:1}
      localStorage.setItem('swarm.v1.projects',JSON.stringify({completed:true,current,recent:[current]}))
    },project)
    await page.reload()
    await page.evaluate(()=>{
      const state=window as typeof window & {launchOutput:string}
      state.launchOutput=''
      window.swarm!.pty.onData(event=>{state.launchOutput+=event.data})
    })
    await page.getByRole('dialog',{name:'Launch Workspace',exact:true}).getByRole('button',{name:'Start',exact:true}).click()
    await expect(page.getByRole('button',{name:/^Agent [12] restart$/})).toHaveCount(2)
    for(const number of [1,2]){
      await expect.poll(()=>page.evaluate(()=>(window as typeof window & {launchOutput:string}).launchOutput)).toContain(`PLAIN-${number}:${project}`)
    }
  } finally {
    await app.close()
    await rm(home,{recursive:true,force:true})
  }
})
