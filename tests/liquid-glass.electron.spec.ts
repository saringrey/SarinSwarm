import {test,expect,_electron as electron} from '@playwright/test'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'

test('larger setup controls share readable liquid glass with workspace and settings',async()=>{
  const home=await mkdtemp(tmpdir()+'/swarm-glass-')
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home}
  delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE ? {executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env} : {args:['out/main/index.js'],env})
  const page=await app.firstWindow(),errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  const material=(element:HTMLElement|SVGElement)=>{
    const style=getComputedStyle(element)
    return {background:style.backgroundColor,gradient:style.backgroundImage,blur:style.backdropFilter,radius:parseFloat(style.borderRadius),shadow:style.boxShadow,font:parseFloat(style.fontSize),height:element.getBoundingClientRect().height}
  }
  const buttonContrast=async()=>{
    const foreground=await page.getByRole('button',{name:'Open Existing',exact:true}).evaluate(node=>getComputedStyle(node).color)
    const shot=await page.getByRole('button',{name:'Open Existing',exact:true}).screenshot({animations:'disabled'})
    return app.evaluate(({nativeImage},{png,foreground})=>{
      const image=nativeImage.createFromBuffer(Buffer.from(png,'base64')),size=image.getSize(),pixels=image.toBitmap()
      const luminance=(rgb:number[])=>rgb.map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0)
      const ink=luminance(foreground.match(/[\d.]+/g)!.slice(0,3).map(Number))
      // Sample clear glass above and below the label, away from its glyphs and rim.
      return Math.min(...[.2,.5,.8].flatMap(x=>[.2,.8].map(y=>{
        const index=(Math.floor(y*size.height)*size.width+Math.floor(x*size.width))*4
        const surface=luminance([pixels[index+2],pixels[index+1],pixels[index]])
        return (Math.max(ink,surface)+.05)/(Math.min(ink,surface)+.05)
      })))
    },{png:shot.toString('base64'),foreground})
  }
  try {
    const setup=page.getByRole('dialog',{name:'Launch Workspace'}),panel=setup.locator('[data-setup-surface]')
    const open=setup.getByRole('button',{name:'Open Existing',exact:true}),directory=setup.getByRole('textbox',{name:'Project directory',exact:true})
    await expect(open).toBeVisible()
    await expect(panel).toHaveCSS('transform','none')
    // Segment options sit on a shared track, so the glass material is read off a standalone action.
    const button=await setup.getByRole('button',{name:'Skip to Workspace',exact:true}).evaluate(material)
    expect(button.font).toBeGreaterThanOrEqual(13)
    expect(button.height).toBeGreaterThanOrEqual(26)
    expect(button.radius).toBeGreaterThanOrEqual(6)
    expect(button.gradient).toContain('linear-gradient')
    expect(button.blur).toContain('blur')
    expect(button.shadow).not.toBe('none')
    expect(await buttonContrast()).toBeGreaterThanOrEqual(4.5)
    await open.hover()
    expect(await buttonContrast()).toBeGreaterThanOrEqual(4.5)
    const field=await directory.evaluate(node=>{
      const wrapper=node.closest('.astryx-text-input')!,style=getComputedStyle(wrapper)
      return {blur:style.backdropFilter,background:style.backgroundColor,gradient:style.backgroundImage,height:wrapper.getBoundingClientRect().height,font:parseFloat(getComputedStyle(node).fontSize)}
    })
    expect(field.blur).toBe(button.blur)
    expect(field.gradient).toContain('linear-gradient')
    // Translucent glass: some of the valley shows through the field.
    expect(field.background).toMatch(/(?:\/|,)\s*0\.\d+\)/)
    expect(field.height).toBeGreaterThanOrEqual(26)
    expect(field.font).toBeGreaterThanOrEqual(13)
    await setup.getByRole('button',{name:'Create New',exact:true}).click()
    await setup.getByRole('textbox',{name:'New project name',exact:true}).fill('Fresh spring')
    await expect(setup.getByRole('textbox',{name:'New project name',exact:true})).toHaveValue('Fresh spring')
    await setup.getByRole('button',{name:'Open Existing',exact:true}).click()
    await page.screenshot({animations:'disabled',path:'docs/glass-2026-10-18/setup.png'})
    await setup.getByRole('button',{name:'Start agents',exact:true}).click()
    await expect(setup.getByRole('alert')).toContainText('Select a project directory')
    await setup.getByRole('button',{name:'Customize agents',exact:true}).click()
    await setup.getByRole('button',{name:'8 agents',exact:true}).click()
    const lastBrief=setup.getByRole('textbox',{name:'Agent 8 brief',exact:true})
    for(const size of [{width:1120,height:760},{width:900,height:640},{width:720,height:640}]) {
      await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(size.width,size.height),size)
      await lastBrief.fill('Review the shared glass surfaces')
      await expect(lastBrief).toBeInViewport()
      await setup.getByRole('button',{name:'Start agents',exact:true}).scrollIntoViewIfNeeded()
      await expect(setup.getByRole('button',{name:'Start agents',exact:true})).toBeInViewport()
      const fit=await panel.evaluate(node=>({width:node.scrollWidth,client:node.clientWidth,bottom:node.getBoundingClientRect().bottom,screen:innerHeight}))
      expect(fit.width).toBeLessThanOrEqual(fit.client+1)
      expect(fit.bottom).toBeLessThanOrEqual(fit.screen+1)
    }
    await page.screenshot({animations:'disabled',path:'docs/glass-2026-10-18/setup-compact.png'})
    await setup.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    const settingsButton=page.getByRole('button',{name:'Settings',exact:true})
    expect((await settingsButton.evaluate(material)).blur).toBe(button.blur)
    const composer=page.locator('.mission-brief-field')
    expect((await composer.evaluate(material)).blur).toBe(field.blur)
    await settingsButton.click()
    const settings=page.getByRole('dialog',{name:'Settings',exact:true}),search=settings.getByRole('textbox',{name:'Find a setting',exact:true})
    const settingsField=await search.evaluate(node=>getComputedStyle(node.closest('.astryx-text-input')!).backdropFilter)
    expect(settingsField).toBe(field.blur)
    await search.fill('Control scale')
    await expect(search).toHaveValue('Control scale')
    await search.press('Tab')
    expect(await page.evaluate(()=>getComputedStyle(document.activeElement!).outlineStyle)).not.toBe('none')
    const tooltip=page.getByRole('tooltip').filter({hasText:'Clear Find a setting'})
    await expect(tooltip).toBeVisible()
    expect((await tooltip.evaluate(material)).blur).toBe(field.blur)
    await page.screenshot({animations:'disabled',path:'docs/glass-2026-10-18/settings.png'})
    await settings.getByRole('button',{name:'Close settings',exact:true}).click()
    await page.emulateMedia({reducedMotion:'reduce'})
    expect(await settingsButton.evaluate(node=>getComputedStyle(node).transitionDuration.split(',').every(duration=>parseFloat(duration)<=.001))).toBe(true)
    expect(errors).toEqual([])
  } finally {await app.close();await rm(home,{recursive:true,force:true})}
})
