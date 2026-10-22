# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: splash-panel.electron.spec.ts >> sage setup balances the wordmark and keeps animated controls functional and accessible
- Location: tests/splash-panel.electron.spec.ts:5:1

# Error details

```
Error: expect(received).toBeLessThan(expected)

Expected: < 0.99
Received:   1

Call Log:
- Timeout 5000ms exceeded while waiting on the predicate
```

# Test source

```ts
  1  | import {test,expect,_electron as electron} from '@playwright/test'
  2  | import {mkdtemp,rm,mkdir} from 'node:fs/promises'
  3  | import {tmpdir} from 'node:os'
  4  | 
  5  | test('sage setup balances the wordmark and keeps animated controls functional and accessible',async()=>{
  6  |   const home=await mkdtemp(tmpdir()+'/swarm-sage-panel-')
  7  |   const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home}
  8  |   delete env.ELECTRON_RUN_AS_NODE
  9  |   const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE?{executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  10 |   const page=await app.firstWindow(),errors:string[]=[]
  11 |   page.on('pageerror',error=>errors.push(error.message))
  12 |   try{
  13 |     await page.emulateMedia({reducedMotion:'no-preference'})
  14 |     const setup=page.getByRole('dialog',{name:'Launch Workspace',exact:true}),panel=setup.locator('[data-setup-surface]'),wordmark=setup.locator('[data-splash-wordmark]')
  15 |     const start=setup.getByRole('button',{name:'Start agents',exact:true})
  16 |     for(const [width,height] of [[1480,960],[1120,760]]){
  17 |       await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(size[0],size[1]),[width,height])
  18 |       await expect(panel).toHaveCSS('transform','none')
  19 |       const glass=(await panel.boundingBox())!,type=(await wordmark.boundingBox())!
  20 |       expect(glass.width/type.width).toBeGreaterThan(.9)
  21 |       expect(glass.width/type.width).toBeLessThan(1.1)
  22 |       expect(glass.height/type.height).toBeGreaterThan(.75)
  23 |       expect(glass.height/type.height).toBeLessThan(.9)
  24 |       await expect(start).toBeInViewport()
  25 |     }
  26 |     await mkdir('docs/sage-panel-2026-10-21',{recursive:true})
  27 |     await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1480,960))
  28 |     await page.screenshot({path:'docs/sage-panel-2026-10-21/splash.png'})
  29 |     const eight=setup.getByRole('button',{name:'8 agents',exact:true})
  30 |     const transform=()=>eight.evaluate(node=>new DOMMatrix(getComputedStyle(node).transform).toFloat64Array().slice(0))
  31 |     await expect(eight).toHaveCSS('color','rgb(208, 224, 178)')
  32 |     const originalShadow=await eight.evaluate(node=>getComputedStyle(node).boxShadow)
  33 |     await eight.hover()
  34 |     await expect.poll(()=>transform().then(matrix=>matrix[13])).toBeLessThan(-1)
  35 |     expect(await eight.evaluate(node=>getComputedStyle(node).boxShadow)).not.toBe(originalShadow)
  36 |     await expect.poll(()=>eight.evaluate(node=>new DOMMatrix(getComputedStyle(node,'::after').transform).m41)).toBeGreaterThan(0)
  37 |     await page.mouse.down()
> 38 |     await expect.poll(()=>transform().then(matrix=>matrix[0])).toBeLessThan(.99)
     |                                                                ^ Error: expect(received).toBeLessThan(expected)
  39 |     await page.mouse.up()
  40 |     await expect(eight).toHaveAttribute('aria-pressed','true')
  41 |     expect(Number(await page.locator('[data-button-particles]').getAttribute('data-particles'))).toBeGreaterThan(0)
  42 |     const create=setup.getByRole('button',{name:'Create New',exact:true})
  43 |     await create.focus()
  44 |     expect(await create.evaluate(node=>getComputedStyle(node).outlineStyle)).not.toBe('none')
  45 |     await page.keyboard.press('Enter')
  46 |     await setup.getByRole('textbox',{name:'New project name',exact:true}).fill('Sage workspace')
  47 |     await expect(setup.getByRole('textbox',{name:'New project name',exact:true})).toHaveValue('Sage workspace')
  48 |     await setup.getByRole('button',{name:'Open Existing',exact:true}).click()
  49 |     await setup.getByRole('button',{name:'Agent setup & appearance…',exact:true}).click()
  50 |     const brief=setup.getByRole('textbox',{name:'Agent 8 brief',exact:true})
  51 |     for(const [width,height] of [[1120,760],[900,640],[720,640]]){
  52 |       await app.evaluate(({BrowserWindow},size)=>{const window=BrowserWindow.getAllWindows()[0];window.setMinimumSize(600,500);window.setSize(size[0],size[1])},[width,height])
  53 |       await brief.fill('Keep the palette cohesive')
  54 |       await expect(brief).toBeInViewport()
  55 |       await start.scrollIntoViewIfNeeded()
  56 |       await expect(start).toBeInViewport()
  57 |       expect(await setup.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true)
  58 |       const bounds=(await panel.boundingBox())!
  59 |       expect(bounds.y+bounds.height).toBeLessThanOrEqual(await page.evaluate(()=>innerHeight))
  60 |     }
  61 |     await page.emulateMedia({reducedMotion:'reduce'})
  62 |     await eight.hover()
  63 |     await expect(eight).toHaveCSS('transform','none')
  64 |     expect(await eight.evaluate(node=>getComputedStyle(node,'::after').display)).toBe('none')
  65 |     await page.evaluate(()=>localStorage.setItem('swarm.v1.preferences',JSON.stringify({reducedMotion:true})))
  66 |     await page.reload()
  67 |     await page.emulateMedia({reducedMotion:'no-preference'})
  68 |     await expect(panel).toHaveAttribute('data-splash-motion','still')
  69 |     await eight.hover()
  70 |     await expect(eight).toHaveCSS('transform','none')
  71 |     expect(await eight.evaluate(node=>getComputedStyle(node,'::after').display)).toBe('none')
  72 |     await setup.getByRole('button',{name:'Close launchpad',exact:true}).click()
  73 |     await expect(setup).toHaveCount(0)
  74 |     expect(errors).toEqual([])
  75 |   }finally{await app.close();await rm(home,{recursive:true,force:true})}
  76 | })
  77 | 
```