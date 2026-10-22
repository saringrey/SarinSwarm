# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: splash-wordmark.electron.spec.ts >> splash scrolls bright serif lettering seamlessly from bottom to top with vivid forest glass and pausable motion
- Location: tests/splash-wordmark.electron.spec.ts:5:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 0
Received: 2
```

# Test source

```ts
  1   | import {test,expect,_electron as electron} from '@playwright/test'
  2   | import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises'
  3   | import {tmpdir} from 'node:os'
  4   | 
  5   | test('splash scrolls bright serif lettering seamlessly from bottom to top with vivid forest glass and pausable motion',async()=>{
  6   |   const home=await mkdtemp(tmpdir()+'/swarm-wordmark-')
  7   |   const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home}
  8   |   delete env.ELECTRON_RUN_AS_NODE
  9   |   const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE?{executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  10  |   const page=await app.firstWindow(),errors:string[]=[]
  11  |   page.on('pageerror',error=>errors.push(error.message))
  12  |   try{
  13  |     await page.emulateMedia({reducedMotion:'no-preference'})
  14  |     await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1480,960))
  15  |     const setup=page.getByRole('dialog',{name:'Launch Workspace',exact:true})
  16  |     const wordmark=setup.getByRole('heading',{name:'Sarin’s Swarm',exact:true}),orbit=wordmark.locator('[data-wordmark-orbit]').last(),scroll=wordmark.locator('[data-wordmark-scroll]').first()
  17  |     await expect(setup.getByText('Launch Workspace',{exact:true})).toHaveCount(0)
  18  |     await expect(wordmark).toBeVisible()
  19  |     await expect(wordmark.locator('pattern')).toHaveCount(2)
  20  |     await expect(wordmark.locator('defs g rect')).toHaveCount(8)
  21  |     await expect(wordmark).toHaveAttribute('data-wordmark-motion','orbit')
  22  |     const transform=()=>orbit.evaluate(node=>getComputedStyle(node).transform)
  23  |     const initial=await transform()
  24  |     await expect.poll(transform).not.toBe(initial)
  25  |     const scrollY=()=>scroll.evaluate(node=>new DOMMatrix(getComputedStyle(node).transform).m42)
  26  |     const y=await scrollY()
  27  |     await expect.poll(scrollY).not.toBe(y)
  28  |     const panel=setup.locator('[data-setup-surface]')
  29  |     await expect(panel).toHaveCSS('transform','none')
  30  |     const glass=await panel.evaluate(node=>{
  31  |       const style=getComputedStyle(node)
  32  |       return {alpha:Number(style.backgroundColor.match(/(?:\/|,)\s*([\d.]+)\)$/)?.[1]),blur:style.backdropFilter,gradient:style.backgroundImage}
  33  |     })
  34  |     expect(glass.alpha).toBeGreaterThanOrEqual(.16)
  35  |     expect(glass.alpha).toBeLessThanOrEqual(.42)
  36  |     expect(glass.blur).toContain('blur(18px)')
  37  |     expect(glass.gradient).toContain('linear-gradient')
  38  |     await expect(wordmark).toHaveCSS('color','rgb(208, 224, 178)')
  39  |     await expect(setup.locator('[data-splash-landscape] img')).toHaveCSS('filter','contrast(1.035) saturate(1.06)')
  40  |     const extent=await wordmark.boundingBox(),screen=await page.evaluate(()=>innerHeight)
  41  |     expect(extent!.y).toBeCloseTo(0,0)
  42  |     expect(extent!.y+extent!.height).toBeCloseTo(screen,0)
  43  |     await mkdir('docs/splash-clarity-2026-10-21',{recursive:true})
  44  |     await page.screenshot({path:'docs/splash-clarity-2026-10-21/splash.png'})
  45  |     await setup.getByRole('button',{name:'Pause landscape',exact:true}).click()
  46  |     await expect(wordmark).toHaveAttribute('data-wordmark-motion','still')
  47  |     const paused=await transform()
  48  |     const scrollPaused=await scrollY()
  49  |     await page.waitForTimeout(180)
  50  |     expect(await transform()).toBe(paused)
  51  |     expect(await scrollY()).toBe(scrollPaused)
  52  |     const phase=async(fraction:number)=>{
  53  |       await wordmark.locator('[data-wordmark-scroll]').evaluateAll((nodes,fraction)=>{
  54  |         for(const node of nodes){const animation=node.getAnimations()[0];animation.currentTime=Number(animation.effect!.getTiming().duration)*fraction}
  55  |       },fraction)
  56  |       return wordmark.screenshot()
  57  |     }
  58  |     // Isolate the lettering from GPU dithering in the scenic image during the seam comparison.
  59  |     await setup.locator('[data-splash-landscape]').evaluate(node=>(node as HTMLElement).style.visibility='hidden')
  60  |     const start=await phase(0),middle=await phase(.5),wrapped=await phase(1)
  61  |     await setup.locator('[data-splash-landscape]').evaluate(node=>(node as HTMLElement).style.removeProperty('visibility'))
  62  |     await writeFile('docs/splash-clarity-2026-10-21/scroll-start.png',start)
  63  |     await writeFile('docs/splash-clarity-2026-10-21/scroll-middle.png',middle)
  64  |     await writeFile('docs/splash-clarity-2026-10-21/scroll-wrapped.png',wrapped)
  65  |     expect(middle.equals(start)).toBe(false)
  66  |     const seam=await app.evaluate(({nativeImage},{start,wrapped})=>{
  67  |       const before=nativeImage.createFromBuffer(Buffer.from(start,'base64')).toBitmap()
  68  |       const after=nativeImage.createFromBuffer(Buffer.from(wrapped,'base64')).toBitmap()
  69  |       let maximum=0
  70  |       for(let index=0;index<before.length;index++)maximum=Math.max(maximum,Math.abs(before[index]-after[index]))
  71  |       return maximum
  72  |     },{start:start.toString('base64'),wrapped:wrapped.toString('base64')})
> 73  |     expect(seam).toBe(0)
      |                  ^ Error: expect(received).toBe(expected) // Object.is equality
  74  |     expect(await scrollY()).toBeCloseTo(0,1)
  75  |     await phase(.5)
  76  |     expect(await scrollY()).toBeLessThan(-25)
  77  |     await setup.getByRole('button',{name:'Resume landscape',exact:true}).click()
  78  |     await expect.poll(transform).not.toBe(paused)
  79  |     await page.emulateMedia({reducedMotion:'reduce'})
  80  |     await expect(wordmark).toHaveAttribute('data-wordmark-motion','still')
  81  |     const reduced=await transform()
  82  |     const scrollReduced=await scrollY()
  83  |     await page.waitForTimeout(180)
  84  |     expect(await transform()).toBe(reduced)
  85  |     expect(await scrollY()).toBe(scrollReduced)
  86  |     for(const [width,height] of [[1120,760],[900,640],[720,640]]){
  87  |       await app.evaluate(({BrowserWindow},size)=>{const window=BrowserWindow.getAllWindows()[0];window.setMinimumSize(600,500);window.setSize(size[0],size[1])},[width,height])
  88  |       await expect(setup.getByRole('button',{name:'Start agents',exact:true})).toBeInViewport()
  89  |       expect(await setup.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true)
  90  |     }
  91  |     await setup.getByRole('button',{name:'Start agents',exact:true}).click()
  92  |     await expect(setup.getByRole('alert')).toContainText('Select a project directory')
  93  |     await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1120,760))
  94  |     await page.evaluate(()=>localStorage.setItem('swarm.v1.preferences',JSON.stringify({reducedMotion:true})))
  95  |     await page.reload()
  96  |     await page.emulateMedia({reducedMotion:'no-preference'})
  97  |     await expect(wordmark).toHaveAttribute('data-wordmark-motion','still')
  98  |     await setup.getByRole('button',{name:'Close launchpad',exact:true}).click()
  99  |     await expect(setup).toHaveCount(0)
  100 |     expect(errors).toEqual([])
  101 |   }finally{await app.close();await rm(home,{recursive:true,force:true})}
  102 | })
  103 | 
```