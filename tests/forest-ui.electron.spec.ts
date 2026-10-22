import {test,expect,_electron as electron} from '@playwright/test'
import {mkdtemp,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'

test('forest workspace has a living ASCII flower, compact tasking, functional particle buttons and distinct navigation icons',async()=>{
  const home=await mkdtemp(tmpdir()+'/swarm-forest-ui-')
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home}
  delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE?{executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  const page=await app.firstWindow(),errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  try{
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1120,760))
    await expect(page.locator('[data-splash-landscape]')).toBeVisible()
    await expect(page.locator('[data-splash-landscape] img')).toHaveAttribute('src',/forest-valley/)
    const start=page.getByRole('button',{name:'Start agents',exact:true})
    const contrast=()=>start.evaluate(node=>{
      const style=getComputedStyle(node),canvas=document.createElement('canvas');canvas.width=canvas.height=1
      const ctx=canvas.getContext('2d')!
      const light=(color:string)=>{ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3).map(value=>{const c=value/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4}).reduce((sum,value,i)=>sum+value*[.2126,.7152,.0722][i],0)}
      const ink=light(style.color),background=light(style.backgroundColor)
      return (Math.max(ink,background)+.05)/(Math.min(ink,background)+.05)
    })
    expect(await contrast()).toBeGreaterThanOrEqual(4.5)
    await start.hover();expect(await contrast()).toBeGreaterThanOrEqual(4.5)
    await mkdir('docs/forest-ui-2026-10-21',{recursive:true})
    await page.screenshot({path:'docs/forest-ui-2026-10-21/valley-setup.png'})
    await page.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    const flower=page.locator('[data-ascii-flower]'),particles=page.locator('[data-button-particles]')
    await expect(flower).toHaveAttribute('data-flower-state','ready')
    await expect(page.locator('.swarm-dock .dv-grid-view.dv-dockview').first()).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
    expect(Number(await flower.getAttribute('data-flower-cells'))).toBeGreaterThan(1000)
    const signature=()=>flower.evaluate(node=>{
      const canvas=node as HTMLCanvasElement,pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data
      let hash=0;for(let i=0;i<pixels.length;i+=997)hash=(hash*33+pixels[i])>>>0
      return hash
    })
    const original=await signature()
    await expect.poll(signature).not.toBe(original)
    const composer=page.getByRole('region',{name:'Task composer'})
    expect((await composer.boundingBox())!.height).toBeLessThan(135)
    await expect(composer.getByRole('textbox',{name:'Task instructions'})).toHaveAttribute('rows','1')
    // Task types are always on show; there is no Options toggle to open first.
    await expect(composer.getByRole('button',{name:'Options',exact:true})).toHaveCount(0)
    await expect(composer.getByRole('button',{name:'/review',exact:true})).toBeVisible()
    await composer.getByRole('textbox',{name:'Task instructions'}).fill('Preserve this task draft')
    await composer.getByRole('button',{name:'/review',exact:true}).click()
    expect(Number(await particles.getAttribute('data-particles'))).toBeGreaterThan(0)
    await expect(composer.getByRole('textbox',{name:'Task instructions'})).toHaveValue('/review Preserve this task draft')
    const resources=page.getByRole('button',{name:'Workspace tools',exact:true}),settings=page.getByRole('button',{name:'Settings',exact:true})
    await expect(resources.locator('svg')).toHaveClass(/lucide-gauge/)
    await expect(settings.locator('svg')).toHaveClass(/lucide-settings/)
    await resources.click();await expect(page.getByRole('dialog',{name:'Workspace tools',exact:true})).toBeVisible()
    await page.getByRole('button',{name:'Close workspace tools',exact:true}).click()
    await settings.click();await expect(page.getByRole('dialog',{name:'Settings',exact:true})).toBeVisible()
    await page.getByRole('button',{name:'Close settings',exact:true}).click()
    for(const width of [1120,900]){
      await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setSize(width,760),width)
      await expect.poll(()=>composer.boundingBox().then(box=>box!.height)).toBeLessThan(135)
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    }
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1120,760))
    await page.screenshot({path:'docs/forest-ui-2026-10-21/workspace.png'})
    await page.emulateMedia({reducedMotion:'reduce'})
    await expect(flower).toHaveAttribute('data-flower-motion','still')
    await page.waitForTimeout(200)
    const frame=await flower.getAttribute('data-flower-frame'),still=await signature()
    await composer.getByRole('button',{name:'/plan',exact:true}).click()
    await page.waitForTimeout(250)
    expect(await flower.getAttribute('data-flower-frame')).toBe(frame)
    expect(await signature()).toBe(still)
    expect(await particles.getAttribute('data-particles')).toBe('0')
    expect(errors).toEqual([])
  }finally{await app.close();await rm(home,{recursive:true,force:true})}
})
