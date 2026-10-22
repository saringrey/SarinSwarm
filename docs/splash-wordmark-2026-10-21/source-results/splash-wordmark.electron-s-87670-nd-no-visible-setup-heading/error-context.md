# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: splash-wordmark.electron.spec.ts >> splash uses a repeating serif wordmark with a pausable diamond orbit and no visible setup heading
- Location: tests/splash-wordmark.electron.spec.ts:5:1

# Error details

```
Error: expect(locator).toHaveAttribute(expected) failed

Locator: getByRole('dialog', { name: 'Launch Workspace', exact: true }).getByRole('heading', { name: 'Sarin’s Swarm', exact: true })
Expected: "still"
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toHaveAttribute" getByRole('dialog', { name: 'Launch Workspace', exact: true }).getByRole('heading', { name: 'Sarin’s Swarm', exact: true }) with timeout 5000ms
  - waiting for getByRole('dialog', { name: 'Launch Workspace', exact: true }).getByRole('heading', { name: 'Sarin’s Swarm', exact: true })

```

```yaml
- dialog "Launch Workspace":
  - link "Skip to content":
    - /url: "#astryx-app-shell-main"
  - main:
    - button "Pause landscape":
      - img
      - status
    - button "Close launchpad":
      - img
      - status
    - button "Open Existing" [pressed]:
      - text: Open Existing
      - status
    - button "Create New":
      - text: Create New
      - status
    - text: Project directory
    - textbox "Project directory":
      - /placeholder: Project folder path…
    - button "Browse":
      - img
      - text: Browse
      - status
    - text: AGENT COUNT
    - button "1 agent":
      - text: 1 agent
      - status
    - button "2 agents":
      - text: 2 agents
      - status
    - button "4 agents" [pressed]:
      - text: 4 agents
      - status
    - button "8 agents":
      - text: 8 agents
      - status
    - text: Primary Agent Runtime
    - img
    - combobox "Primary Agent Runtime": Codex CLI
    - button "Agent setup & appearance…":
      - img
      - text: Agent setup & appearance…
    - button "Skip to Workspace":
      - text: Skip to Workspace
      - status
    - button "Start agents":
      - img
      - text: Start agents
      - status
```

# Test source

```ts
  1  | import {test,expect,_electron as electron} from '@playwright/test'
  2  | import {mkdtemp,rm,mkdir} from 'node:fs/promises'
  3  | import {tmpdir} from 'node:os'
  4  | 
  5  | test('splash uses a repeating serif wordmark with a pausable diamond orbit and no visible setup heading',async()=>{
  6  |   const home=await mkdtemp(tmpdir()+'/swarm-wordmark-')
  7  |   const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home}
  8  |   delete env.ELECTRON_RUN_AS_NODE
  9  |   const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE?{executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  10 |   const page=await app.firstWindow(),errors:string[]=[]
  11 |   page.on('pageerror',error=>errors.push(error.message))
  12 |   try{
  13 |     await page.emulateMedia({reducedMotion:'no-preference'})
  14 |     await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1480,960))
  15 |     const setup=page.getByRole('dialog',{name:'Launch Workspace',exact:true})
  16 |     const wordmark=setup.getByRole('heading',{name:'Sarin’s Swarm',exact:true}),orbit=wordmark.locator('[data-wordmark-orbit]').last()
  17 |     await expect(setup.getByText('Launch Workspace',{exact:true})).toHaveCount(0)
  18 |     await expect(wordmark).toBeVisible()
  19 |     await expect(wordmark.locator('pattern')).toHaveCount(2)
  20 |     await expect(wordmark.locator('g rect')).toHaveCount(8)
  21 |     await expect(wordmark).toHaveAttribute('data-wordmark-motion','orbit')
  22 |     const transform=()=>orbit.evaluate(node=>getComputedStyle(node).transform)
  23 |     const initial=await transform()
  24 |     await expect.poll(transform).not.toBe(initial)
  25 |     await mkdir('docs/splash-wordmark-2026-10-21',{recursive:true})
  26 |     await page.screenshot({path:'docs/splash-wordmark-2026-10-21/splash.png'})
  27 |     await setup.getByRole('button',{name:'Pause landscape',exact:true}).click()
  28 |     await expect(wordmark).toHaveAttribute('data-wordmark-motion','still')
  29 |     const paused=await transform()
  30 |     await page.waitForTimeout(180)
  31 |     expect(await transform()).toBe(paused)
  32 |     await setup.getByRole('button',{name:'Resume landscape',exact:true}).click()
  33 |     await expect.poll(transform).not.toBe(paused)
  34 |     await page.emulateMedia({reducedMotion:'reduce'})
  35 |     await expect(wordmark).toHaveAttribute('data-wordmark-motion','still')
  36 |     const reduced=await transform()
  37 |     await page.waitForTimeout(180)
  38 |     expect(await transform()).toBe(reduced)
  39 |     for(const [width,height] of [[1120,760],[900,640],[720,640]]){
  40 |       await app.evaluate(({BrowserWindow},size)=>{const window=BrowserWindow.getAllWindows()[0];window.setMinimumSize(600,500);window.setSize(size[0],size[1])},[width,height])
  41 |       await expect(setup.getByRole('button',{name:'Start agents',exact:true})).toBeInViewport()
  42 |       expect(await setup.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true)
  43 |     }
  44 |     await setup.getByRole('button',{name:'Start agents',exact:true}).click()
  45 |     await expect(setup.getByRole('alert')).toContainText('Select a project directory')
  46 |     await page.evaluate(()=>localStorage.setItem('swarm.v1.preferences',JSON.stringify({reducedMotion:true})))
  47 |     await page.reload()
> 48 |     await expect(wordmark).toHaveAttribute('data-wordmark-motion','still')
     |                            ^ Error: expect(locator).toHaveAttribute(expected) failed
  49 |     await setup.getByRole('button',{name:'Close launchpad',exact:true}).click()
  50 |     await expect(setup).toHaveCount(0)
  51 |     expect(errors).toEqual([])
  52 |   }finally{await app.close();await rm(home,{recursive:true,force:true})}
  53 | })
  54 | 
```