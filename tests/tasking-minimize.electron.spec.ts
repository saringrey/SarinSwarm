import {test,expect,_electron as electron} from '@playwright/test'
import {mkdtemp,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'

test('tasking minimizes without losing drafts or run controls and restores with the button or shortcut',async()=>{
  const home=await mkdtemp(tmpdir()+'/swarm-tasking-minimize-')
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home}
  delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE?{executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  const page=await app.firstWindow(),errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  try {
    await page.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    const composer=page.getByRole('region',{name:'Task composer'})
    const instructions=composer.getByRole('textbox',{name:'Task instructions'})
    const minimize=composer.getByRole('button',{name:'Minimize tasking',exact:true})
    const show=composer.getByRole('button',{name:'Show tasking',exact:true})
    await instructions.fill('Keep my task draft')
    const expandedHeight=(await composer.boundingBox())!.height
    await minimize.click()
    await expect(instructions).toBeHidden()
    await expect(show).toBeFocused()
    await expect(show).toHaveAttribute('aria-expanded','false')
    expect((await composer.boundingBox())!.height).toBeLessThan(expandedHeight/2)
    await mkdir('docs/tasking-minimize-2026-10-19',{recursive:true})
    await page.screenshot({path:'docs/tasking-minimize-2026-10-19/minimized.png'})
    await show.click()
    await expect(minimize).toBeFocused()
    await expect(instructions).toHaveValue('Keep my task draft')
    await composer.getByRole('button',{name:'Message',exact:true}).click()
    await minimize.click()
    await show.click()
    await expect(composer.getByRole('button',{name:'Message',exact:true})).toHaveAttribute('aria-pressed','true')
    await minimize.click()
    await page.keyboard.press('Meta+k')
    await expect(instructions).toBeFocused()
    await expect(instructions).toHaveValue('Keep my task draft')
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.send('runs:change',{id:'minimize-fixture',prompt:'Task remains active',status:'running',tasks:[],targets:[],summary:'',startedAt:1}))
    const expand=composer.getByRole('button',{name:'Expand & steer',exact:true})
    await expand.click()
    await minimize.click()
    await expect(expand).toBeFocused()
    await expect(composer.getByRole('button',{name:'Pause',exact:true})).toBeVisible()
    await expect(composer.getByRole('button',{name:'Stop',exact:true})).toBeVisible()
    await expect(instructions).toBeHidden()
    await expand.click()
    await expect(instructions).toHaveValue('Keep my task draft')
    await page.screenshot({path:'docs/tasking-minimize-2026-10-19/restored.png'})
    expect(errors).toEqual([])
  } finally {await app.close();await rm(home,{recursive:true,force:true})}
})
