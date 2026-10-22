import {test,expect,_electron as electron} from '@playwright/test'
import {mkdtemp,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'

test('sage setup balances the wordmark and keeps animated controls functional and accessible',async()=>{
  const home=await mkdtemp(tmpdir()+'/swarm-sage-panel-')
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home}
  delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE?{executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  const page=await app.firstWindow(),errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  try{
    await page.emulateMedia({reducedMotion:'no-preference'})
    const setup=page.getByRole('dialog',{name:'Launch Workspace',exact:true}),panel=setup.locator('[data-setup-surface]'),wordmark=setup.locator('[data-splash-wordmark]')
    const start=setup.getByRole('button',{name:'Start agents',exact:true})
    for(const [width,height] of [[1480,960],[1120,760]]){
      await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(size[0],size[1]),[width,height])
      await expect(panel).toHaveCSS('transform','none')
      const glass=(await panel.boundingBox())!,type=(await wordmark.boundingBox())!
      expect(glass.width/type.width).toBeGreaterThan(.6)
      expect(glass.width/type.width).toBeLessThan(1.1)
      // The glass hugs its rows instead of stretching them apart to fill the window.
      expect(glass.height/type.height).toBeLessThan(.75)
      const rows=await panel.evaluate(node=>[...node.children].map(child=>child.getBoundingClientRect()))
      for(let i=1;i<rows.length;i++) expect(rows[i].top-rows[i-1].bottom).toBeLessThanOrEqual(16)
      await expect(start).toBeInViewport()
    }
    await mkdir('docs/sage-panel-2026-10-21',{recursive:true})
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1480,960))
    await page.screenshot({path:'docs/sage-panel-2026-10-21/splash.png'})
    const eight=setup.getByRole('button',{name:'8 agents',exact:true})
    const transform=()=>eight.evaluate(node=>new DOMMatrix(getComputedStyle(node).transform).toFloat64Array().slice(0))
    await expect(eight).toHaveCSS('color','rgb(208, 224, 178)')
    // Segment options stay put on hover: they brighten, and the lit indicator does the moving.
    const opacity=()=>eight.evaluate(node=>Number(getComputedStyle(node).opacity))
    const idle=await opacity()
    await eight.hover()
    await expect.poll(opacity).toBeGreaterThan(idle)
    expect((await transform())[13]).toBe(0)
    await expect.poll(()=>eight.evaluate(node=>new DOMMatrix(getComputedStyle(node,'::after').transform).m41)).toBeGreaterThan(0)
    await page.mouse.down()
    await expect.poll(()=>transform().then(matrix=>matrix[0])).toBeLessThan(.99)
    await page.mouse.up()
    await expect(eight).toHaveAttribute('aria-pressed','true')
    const indicator=setup.getByRole('group',{name:'Agent count',exact:true}).locator('[data-segment-indicator]')
    await expect.poll(async()=>{const lit=(await indicator.boundingBox())!,chosen=(await eight.boundingBox())!;return Math.abs(lit.x-chosen.x)}).toBeLessThan(4)
    expect(Number(await page.locator('[data-button-particles]').getAttribute('data-particles'))).toBeGreaterThan(0)
    const create=setup.getByRole('button',{name:'Create New',exact:true})
    await create.focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await expect(create).toBeFocused()
    expect(await create.evaluate(node=>getComputedStyle(node).outlineStyle)).not.toBe('none')
    await page.keyboard.press('Enter')
    await setup.getByRole('textbox',{name:'New project name',exact:true}).fill('Sage workspace')
    await expect(setup.getByRole('textbox',{name:'New project name',exact:true})).toHaveValue('Sage workspace')
    await setup.getByRole('button',{name:'Open Existing',exact:true}).click()
    await setup.getByRole('button',{name:'Customize agents',exact:true}).click()
    const brief=setup.getByRole('textbox',{name:'Agent 8 brief',exact:true})
    for(const [width,height] of [[1120,760],[900,640],[720,640]]){
      await app.evaluate(({BrowserWindow},size)=>{const window=BrowserWindow.getAllWindows()[0];window.setMinimumSize(600,500);window.setSize(size[0],size[1])},[width,height])
      await brief.fill('Keep the palette cohesive')
      await expect(brief).toBeInViewport()
      await start.scrollIntoViewIfNeeded()
      await expect(start).toBeInViewport()
      expect(await setup.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true)
      const bounds=(await panel.boundingBox())!
      expect(bounds.y+bounds.height).toBeLessThanOrEqual(await page.evaluate(()=>innerHeight))
    }
    await page.emulateMedia({reducedMotion:'reduce'})
    await eight.hover()
    await expect(eight).toHaveCSS('transform','none')
    expect(await eight.evaluate(node=>getComputedStyle(node,'::after').display)).toBe('none')
    await page.evaluate(()=>localStorage.setItem('swarm.v1.preferences',JSON.stringify({reducedMotion:true})))
    await page.reload()
    await page.emulateMedia({reducedMotion:'no-preference'})
    await expect(panel).toHaveAttribute('data-splash-motion','still')
    await eight.hover()
    await expect(eight).toHaveCSS('transform','none')
    expect(await eight.evaluate(node=>getComputedStyle(node,'::after').display)).toBe('none')
    await setup.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    await expect(setup).toHaveCount(0)
    expect(errors).toEqual([])
  }finally{await app.close();await rm(home,{recursive:true,force:true})}
})
