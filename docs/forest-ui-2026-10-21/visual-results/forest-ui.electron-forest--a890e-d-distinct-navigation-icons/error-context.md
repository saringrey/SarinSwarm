# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: forest-ui.electron.spec.ts >> forest workspace has a living ASCII flower, compact tasking, functional particle buttons and distinct navigation icons
- Location: tests/forest-ui.electron.spec.ts:5:1

# Error details

```
Error: expect(locator).toHaveAttribute(expected) failed

Locator:  locator('[data-ascii-flower]')
Expected: "still"
Received: "sway"
Timeout:  5000ms

Call log:
  - Expect "toHaveAttribute" locator('[data-ascii-flower]') with timeout 5000ms
  - waiting for locator('[data-ascii-flower]')
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="54" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="55" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="56" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="58" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="61" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="72" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="83" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="93" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="104" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="116" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="126" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="137" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="149" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"
    - locator resolved to <canvas width="899" height="723" aria-hidden="true" data-flower-frame="159" data-ascii-flower="true" data-flower-motion="sway" data-flower-state="ready" data-flower-cells="14545"></canvas>
    - unexpected value "sway"

```

# Test source

```ts
  1  | import {test,expect,_electron as electron} from '@playwright/test'
  2  | import {mkdtemp,rm,mkdir} from 'node:fs/promises'
  3  | import {tmpdir} from 'node:os'
  4  | 
  5  | test('forest workspace has a living ASCII flower, compact tasking, functional particle buttons and distinct navigation icons',async()=>{
  6  |   const home=await mkdtemp(tmpdir()+'/swarm-forest-ui-')
  7  |   const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home}
  8  |   delete env.ELECTRON_RUN_AS_NODE
  9  |   const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE?{executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  10 |   const page=await app.firstWindow(),errors:string[]=[]
  11 |   page.on('pageerror',error=>errors.push(error.message))
  12 |   try{
  13 |     await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1120,760))
  14 |     await expect(page.locator('[data-splash-landscape]')).toBeVisible()
  15 |     await expect(page.locator('[data-splash-landscape] img')).toHaveAttribute('src',/forest-valley/)
  16 |     await mkdir('docs/forest-ui-2026-10-21',{recursive:true})
  17 |     await page.screenshot({path:'docs/forest-ui-2026-10-21/valley-setup.png'})
  18 |     await page.getByRole('button',{name:'Close launchpad',exact:true}).click()
  19 |     const flower=page.locator('[data-ascii-flower]'),particles=page.locator('[data-button-particles]')
  20 |     await expect(flower).toHaveAttribute('data-flower-state','ready')
  21 |     expect(Number(await flower.getAttribute('data-flower-cells'))).toBeGreaterThan(1000)
  22 |     const signature=()=>flower.evaluate(node=>{
  23 |       const canvas=node as HTMLCanvasElement,pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data
  24 |       let hash=0;for(let i=0;i<pixels.length;i+=997)hash=(hash*33+pixels[i])>>>0
  25 |       return hash
  26 |     })
  27 |     const original=await signature()
  28 |     await expect.poll(signature).not.toBe(original)
  29 |     const composer=page.getByRole('region',{name:'Task composer'})
  30 |     expect((await composer.boundingBox())!.height).toBeLessThan(135)
  31 |     await expect(composer.getByRole('textbox',{name:'Task instructions'})).toHaveAttribute('rows','1')
  32 |     const options=composer.getByRole('button',{name:'Options',exact:true})
  33 |     await expect(options).toHaveAttribute('aria-expanded','false')
  34 |     await options.click()
  35 |     await expect(options).toHaveAttribute('aria-expanded','true')
  36 |     await expect(composer.getByRole('button',{name:'/review',exact:true})).toBeVisible()
  37 |     expect(Number(await particles.getAttribute('data-particles'))).toBeGreaterThan(0)
  38 |     await composer.getByRole('textbox',{name:'Task instructions'}).fill('Preserve this task draft')
  39 |     await composer.getByRole('button',{name:'/review',exact:true}).click()
  40 |     await expect(composer.getByRole('textbox',{name:'Task instructions'})).toHaveValue('/review Preserve this task draft')
  41 |     await options.click()
  42 |     await expect(composer.getByRole('button',{name:'/review',exact:true})).toBeHidden()
  43 |     const resources=page.getByRole('button',{name:'Workspace tools',exact:true}),settings=page.getByRole('button',{name:'Settings',exact:true})
  44 |     await expect(resources.locator('svg')).toHaveClass(/lucide-gauge/)
  45 |     await expect(settings.locator('svg')).toHaveClass(/lucide-settings/)
  46 |     await resources.click();await expect(page.getByRole('dialog',{name:'Workspace tools',exact:true})).toBeVisible()
  47 |     await page.getByRole('button',{name:'Close workspace tools',exact:true}).click()
  48 |     await settings.click();await expect(page.getByRole('dialog',{name:'Settings',exact:true})).toBeVisible()
  49 |     await page.getByRole('button',{name:'Close settings',exact:true}).click()
  50 |     for(const width of [1120,900]){
  51 |       await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setSize(width,760),width)
  52 |       await expect.poll(()=>composer.boundingBox().then(box=>box!.height)).toBeLessThan(135)
  53 |       expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  54 |     }
  55 |     await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1120,760))
  56 |     await page.screenshot({path:'docs/forest-ui-2026-10-21/workspace.png'})
  57 |     await page.emulateMedia({reducedMotion:'reduce'})
> 58 |     await expect(flower).toHaveAttribute('data-flower-motion','still')
     |                          ^ Error: expect(locator).toHaveAttribute(expected) failed
  59 |     await page.waitForTimeout(200)
  60 |     const frame=await flower.getAttribute('data-flower-frame'),still=await signature()
  61 |     await options.click()
  62 |     await page.waitForTimeout(250)
  63 |     expect(await flower.getAttribute('data-flower-frame')).toBe(frame)
  64 |     expect(await signature()).toBe(still)
  65 |     expect(await particles.getAttribute('data-particles')).toBe('0')
  66 |     expect(errors).toEqual([])
  67 |   }finally{await app.close();await rm(home,{recursive:true,force:true})}
  68 | })
  69 | 
```