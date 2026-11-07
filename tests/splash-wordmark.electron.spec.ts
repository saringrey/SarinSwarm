import {test,expect,_electron as electron} from '@playwright/test'
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'

test('splash scrolls bright serif lettering seamlessly from bottom to top with vivid forest glass and pausable motion',async()=>{
  const home=await mkdtemp(tmpdir()+'/swarm-wordmark-')
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home}
  delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE?{executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  const page=await app.firstWindow(),errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  try{
    await page.emulateMedia({reducedMotion:'no-preference'})
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1480,960))
    const setup=page.getByRole('dialog',{name:'Launch Workspace',exact:true})
    const wordmark=setup.getByRole('heading',{name:'SarinSwarm',exact:true}),orbit=wordmark.locator('[data-wordmark-orbit]').last(),scroll=wordmark.locator('[data-wordmark-scroll]').first()
    await expect(setup.getByText('Launch Workspace',{exact:true})).toHaveCount(0)
    await expect(wordmark).toBeVisible()
    await expect(wordmark.locator('[data-wordmark-scroll]')).toHaveCount(2)
    await expect(wordmark.locator('defs g rect')).toHaveCount(8)
    await expect(wordmark).toHaveAttribute('data-wordmark-motion','orbit')
    const transform=()=>orbit.evaluate(node=>getComputedStyle(node).transform)
    const initial=await transform()
    await expect.poll(transform).not.toBe(initial)
    const scrollY=()=>scroll.evaluate(node=>Number(node.getAttribute('transform')?.match(/translate\(0 ([-\d.e]+)\)/)?.[1] ?? 0))
    const y=await scrollY()
    await expect.poll(scrollY).not.toBe(y)
    const panel=setup.locator('[data-setup-surface]')
    await expect(panel).toHaveCSS('transform','none')
    const glass=await panel.evaluate(node=>{
      const style=getComputedStyle(node)
      return {alpha:Number(style.backgroundColor.match(/(?:\/|,)\s*([\d.]+)\)$/)?.[1]),blur:style.backdropFilter,gradient:style.backgroundImage}
    })
    expect(glass.alpha).toBeGreaterThanOrEqual(.04)
    expect(glass.alpha).toBeLessThanOrEqual(.18)
    expect(glass.blur).toContain('blur(18px)')
    expect(glass.gradient).toContain('linear-gradient')
    await expect(wordmark).toHaveCSS('color','rgb(208, 224, 178)')
    await expect(setup.locator('[data-splash-landscape] img')).toHaveCSS('filter','contrast(1.035) saturate(1.06)')
    // The lettering rises into place as it loads; measure where it settles.
    await wordmark.evaluate(node=>Promise.all(node.getAnimations().map(animation=>animation.finished)))
    const extent=await wordmark.boundingBox(),screen=await page.evaluate(()=>innerHeight)
    expect(extent!.y).toBeCloseTo(0,0)
    expect(extent!.y+extent!.height).toBeCloseTo(screen,0)
    await mkdir('docs/splash-clarity-2026-10-21',{recursive:true})
    await page.screenshot({path:'docs/splash-clarity-2026-10-21/splash.png'})
    // There is no pause button any more; hold the lettering still directly to inspect the seam.
    await expect(setup.getByRole('button',{name:'Pause landscape',exact:true})).toHaveCount(0)
    await wordmark.evaluate(node=>node.querySelectorAll('[data-wordmark-orbit],[data-wordmark-scroll]').forEach(item=>item.getAnimations().forEach(animation=>animation.pause())))
    const paused=await transform()
    const scrollPaused=await scrollY()
    await page.waitForTimeout(180)
    expect(await transform()).toBe(paused)
    expect(await scrollY()).toBe(scrollPaused)
    const phase=async(fraction:number)=>{
      await wordmark.locator('[data-wordmark-scroll]').evaluateAll((nodes,fraction)=>{
        for(const node of nodes){const animation=node.getAnimations()[0];animation.currentTime=Number(animation.effect!.getTiming().duration)*fraction}
      },fraction)
      return wordmark.screenshot()
    }
    // Isolate the lettering during the seam comparison.
    await setup.locator('[data-splash-landscape]').evaluate(node=>(node as HTMLElement).style.display='none')
    const start=await phase(0),middle=await phase(.5),wrapped=await phase(1)
    await setup.locator('[data-splash-landscape]').evaluate(node=>(node as HTMLElement).style.removeProperty('display'))
    await writeFile('docs/splash-clarity-2026-10-21/scroll-start.png',start)
    await writeFile('docs/splash-clarity-2026-10-21/scroll-middle.png',middle)
    await writeFile('docs/splash-clarity-2026-10-21/scroll-wrapped.png',wrapped)
    expect(middle.equals(start)).toBe(false)
    const seam=await app.evaluate(({nativeImage},{start,wrapped})=>{
      const before=nativeImage.createFromBuffer(Buffer.from(start,'base64')).toBitmap()
      const after=nativeImage.createFromBuffer(Buffer.from(wrapped,'base64')).toBitmap()
      let maximum=0,total=0
      for(let index=0;index<before.length;index++){const difference=Math.abs(before[index]-after[index]);maximum=Math.max(maximum,difference);total+=difference}
      return {maximum,mean:total/before.length}
    },{start:start.toString('base64'),wrapped:wrapped.toString('base64')})
    // Allow 8-bit GPU color rounding while requiring the wrapped typography to align.
    expect(seam.maximum).toBeLessThanOrEqual(4)
    expect(seam.mean).toBeLessThan(.01)
    expect(await scrollY()).toBeCloseTo(0,1)
    await phase(.5)
    expect(await scrollY()).toBeLessThan(-25)
    await wordmark.evaluate(node=>node.querySelectorAll('[data-wordmark-orbit],[data-wordmark-scroll]').forEach(item=>item.getAnimations().forEach(animation=>animation.play())))
    await expect.poll(transform).not.toBe(paused)
    await page.emulateMedia({reducedMotion:'reduce'})
    await expect(wordmark).toHaveAttribute('data-wordmark-motion','still')
    const reduced=await transform()
    const scrollReduced=await scrollY()
    await page.waitForTimeout(180)
    expect(await transform()).toBe(reduced)
    expect(await scrollY()).toBe(scrollReduced)
    for(const [width,height] of [[1120,760],[900,640],[720,640]]){
      await app.evaluate(({BrowserWindow},size)=>{const window=BrowserWindow.getAllWindows()[0];window.setMinimumSize(600,500);window.setSize(size[0],size[1])},[width,height])
      await expect(setup.getByRole('button',{name:'Start agents',exact:true})).toBeInViewport()
      expect(await setup.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true)
    }
    await setup.getByRole('button',{name:'Start agents',exact:true}).click()
    await expect(setup.getByRole('alert')).toContainText('Select a project directory')
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1120,760))
    await page.evaluate(()=>localStorage.setItem('swarm.v1.preferences',JSON.stringify({reducedMotion:true})))
    await page.reload()
    await page.emulateMedia({reducedMotion:'no-preference'})
    await expect(wordmark).toHaveAttribute('data-wordmark-motion','still')
    await setup.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    await expect(setup).toHaveCount(0)
    expect(errors).toEqual([])
  }finally{await app.close();await rm(home,{recursive:true,force:true})}
})
