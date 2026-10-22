import {test,expect,_electron as electron} from '@playwright/test'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'

test('the launcher composes real agents, returns to the workspace, and resumes safely',async()=>{
  const home=await mkdtemp(tmpdir()+'/swarm-setup-')
  const env: Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home};delete env.ELECTRON_RUN_AS_NODE
  const launch=()=>electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE ? {executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  let app=await launch()
  try {
    let page=await app.firstWindow()
    // Rows is the arrangement under test; it lives in Settings → Layout Defaults.
    await page.evaluate(()=>localStorage.setItem('swarm.v1.preferences',JSON.stringify({reducedMotion:false,iconAnimation:true,paneArrangement:'rows'})))
    await page.reload()
    let setup=page.getByRole('dialog',{name:'Launch Workspace',exact:true})
    await expect(setup).toBeVisible()
    await expect(page.locator('#swarm-workspace')).toBeHidden()
    const launchBox=(await setup.boundingBox())!
    const viewport=await page.evaluate(()=>({width:innerWidth,height:innerHeight}))
    expect(launchBox).toMatchObject({x:0,y:0,...viewport})
    const launchBounds=await app.evaluate(({BrowserWindow,screen})=>({bounds:BrowserWindow.getAllWindows()[0].getBounds(),area:screen.getPrimaryDisplay().workArea}))
    expect(launchBounds.bounds.width).toBe(Math.min(1120,launchBounds.area.width))
    await page.keyboard.press('Meta+Shift+k')
    await expect(page.getByRole('dialog',{name:'Open macOS app'})).toHaveCount(0)
    await page.screenshot({path:'docs/launch-screen.png'})

    await setup.getByRole('textbox',{name:'Project directory',exact:true}).fill(process.cwd())
    // Every runtime the cockpit can start is offered, whether or not it is installed.
    await setup.getByRole('combobox',{name:'Primary Agent Runtime',exact:true}).click()
    for(const name of ['OpenCode','Hermes','Freebuff','Cline','Claude Code','Codex CLI','Gemini CLI','Local shell']) {
      await expect(page.getByRole('option',{name:new RegExp('^'+name)})).toHaveCount(1)
    }
    await page.getByRole('option',{name:/^Local shell/}).click()
    await setup.getByRole('button',{name:'4 agents',exact:true}).click()
    await setup.getByRole('button',{name:'Customize agents',exact:true}).click()
    await expect(setup.getByRole('textbox',{name:'Agent 4 brief',exact:true})).toHaveCount(1)
    await expect(setup.getByRole('textbox',{name:'Agent 5 brief',exact:true})).toHaveCount(0)
    await setup.getByRole('textbox',{name:'Agent 4 brief',exact:true}).fill('Review the interface')
    await page.screenshot({path:'docs/setup-compose.png'})
    await setup.getByRole('button',{name:'Start agents',exact:true}).click()
    await expect(setup).toHaveCount(0)
    await expect(page.getByRole('button',{name:/^Agent \d+ restart$/})).toHaveCount(4)
    await expect.poll(()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getBounds().width)).toBe(Math.min(1480,launchBounds.area.width))
    const panes=page.getByRole('region',{name:/^Agent \d+ terminal$/})
    await expect(panes).toHaveCount(4)
    const widths=await panes.evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().width))
    expect(Math.max(...widths)-Math.min(...widths)).toBeLessThan(4)
    // Rows: each pane spans the workspace.
    expect(widths[0]).toBeGreaterThan((await page.locator('#swarm-workspace').boundingBox())!.width*.8)

    const icon=page.locator('[data-brand-actions]').getByRole('button',{name:'Settings',exact:true})
    await icon.hover()
    await expect.poll(()=>icon.evaluate(node=>getComputedStyle(node.querySelector('svg')!).transform)).not.toBe('none')
    await icon.click()
    await expect(page.getByRole('dialog',{name:'Settings',exact:true})).toBeVisible()
    await page.keyboard.press('Escape')
    await page.emulateMedia({reducedMotion:'reduce'})
    await icon.hover()
    await expect.poll(()=>icon.evaluate(node=>getComputedStyle(node.querySelector('svg')!).transform)).toBe('none')

    // Reopening setup preserves the user's workspace geometry on return.
    const resized=await app.evaluate(({BrowserWindow})=>{
      const window=BrowserWindow.getAllWindows()[0];window.setBounds({x:30,y:50,width:1200,height:800});return window.getNormalBounds()
    })
    await page.locator('[data-project-switcher]').click()
    await expect(setup).toBeVisible()
    await expect(page.locator('#swarm-workspace')).toBeHidden()
    await setup.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    await expect.poll(()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getNormalBounds())).toEqual(resized)

    // A relaunch offers setup again, and skipping it restores the composed swarm, stopped.
    await app.close()
    app=await launch();page=await app.firstWindow();setup=page.getByRole('dialog',{name:'Launch Workspace',exact:true})
    await expect(setup).toBeVisible()
    await setup.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    await expect(setup).toHaveCount(0)
    await expect(page.getByRole('textbox',{name:'Agent 4 brief',exact:true})).toHaveValue('Review the interface')
    await expect(page.getByRole('button',{name:/^Agent \d+ launch$/})).toHaveCount(4)
    await page.screenshot({path:'docs/setup-workspace.png'})
  } finally {await app.close().catch(()=>undefined);await rm(home,{recursive:true,force:true})}
})
