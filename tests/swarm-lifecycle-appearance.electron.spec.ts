import { test, expect, _electron as electron, type Page, type ElectronApplication } from '@playwright/test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function launch(dir: string): Promise<{app:ElectronApplication,page:Page}> {
  const env=Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)) as Record<string,string>
  env.SWARM_TEST_USER_DATA=dir; delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch({args:['out/main/index.js'],env})
  return {app,page:await app.firstWindow()}
}
async function createSwarm(page:Page): Promise<void> {
  const setup=page.getByRole('dialog',{name:'Launch Workspace',exact:true})
  await setup.getByRole('textbox',{name:'Project directory',exact:true}).fill(process.cwd())
  await setup.getByRole('button',{name:'Start agents',exact:true}).click()
  await expect(page.getByRole('region',{name:'Agent 4 terminal',exact:true})).toBeVisible({timeout:20000})
}

test('remove an agent or all agents without deleting project files',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'swarm-delete-'));let app:ElectronApplication|undefined
  try {
    const launched=await launch(dir);app=launched.app;const {page}=launched
    await createSwarm(page)
    const first=page.getByRole('region',{name:'Agent 1 terminal',exact:true})
    await first.getByRole('button',{name:'Agent 1 pane options',exact:true}).click()
    await page.getByRole('menuitem',{name:'Remove agent',exact:true}).click()
    await page.getByRole('alertdialog',{name:'Remove agent 01?',exact:true}).getByRole('button',{name:'Remove agent',exact:true}).click()
    for(const n of [1,2,3]) await expect(page.getByRole('region',{name:`Agent ${n} terminal`,exact:true})).toBeVisible()
    await expect(page.getByRole('region',{name:'Agent 4 terminal',exact:true})).toHaveCount(0)
    expect((await page.evaluate(()=>JSON.parse(localStorage.getItem('swarm.v1.projects')!))).current.agents).toHaveLength(3)
    await expect(page.locator('[data-remove-selected-agents]')).toHaveCount(0)
    await page.getByRole('button',{name:'Select agents',exact:true}).click()
    const rows=page.locator('[data-agent-selection-row]')
    await expect(rows).toHaveCount(3)
    await rows.nth(1).click();await rows.nth(2).click()
    const removeSelected=page.getByRole('button',{name:'Remove 2 selected agents',exact:true})
    await expect(removeSelected).toBeVisible()
    const headerActions=page.locator('[data-agent-header-actions]')
    await expect(headerActions).toBeVisible()
    await expect(page.locator('[data-sidebar-actions]').getByRole('button',{name:'Select agents'})).toHaveCount(0)
    await expect(page.locator('[data-brand-actions]').getByRole('button',{name:'Settings',exact:true})).toBeVisible()
    const selectBounds=await page.getByRole('button',{name:'Done selecting agents',exact:true}).boundingBox()
    const removeBounds=await removeSelected.boundingBox()
    expect(selectBounds&&removeBounds).toBeTruthy()
    expect(Math.abs(removeBounds!.y-selectBounds!.y)).toBeLessThan(8)
    expect(removeBounds!.x).toBeGreaterThan(selectBounds!.x)
    await removeSelected.click()
    const selectedDialog=page.getByRole('alertdialog',{name:'Remove 2 selected agents?',exact:true})
    await selectedDialog.getByRole('button',{name:'Remove 2 agents',exact:true}).click()
    await expect(page.getByRole('region',{name:'Agent 1 terminal',exact:true})).toBeVisible()
    await expect(page.locator('[data-agent-selection-row]')).toHaveCount(1)
    expect((await page.evaluate(()=>JSON.parse(localStorage.getItem('swarm.v1.projects')!))).current.agents).toHaveLength(1)
    await page.getByRole('button',{name:'Add agent',exact:true}).click()
    await page.getByRole('menuitem',{name:'Remove workspace setup…',exact:true}).click()
    const dialog=page.getByRole('alertdialog',{name:'Remove agents from this workspace?',exact:true})
    await expect(dialog).toContainText('1 agent')
    await dialog.getByRole('button',{name:'Remove agents',exact:true}).click()
    await expect(page.getByRole('dialog',{name:'Launch Workspace',exact:true})).toBeVisible()
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('swarm.v1.projects')!))).toMatchObject({completed:false,current:null})
    expect(existsSync(process.cwd())).toBe(true)
  } finally { await app?.close();await rm(dir,{recursive:true,force:true}) }
})

test('clears stale PTY sessions instead of restoring duplicate agent rows',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'swarm-stale-sessions-'));let app:ElectronApplication|undefined
  try {
    const first=await launch(dir);app=first.app
    await first.page.evaluate(()=>localStorage.setItem('swarm.v1.sessions',JSON.stringify([
      {id:'old-session-1a',panel:'agent-1',name:'Agent 1',number:1,preset:'opencode',state:'active',pid:12345},
      {id:'old-session-1b',panel:'agent-1',name:'Agent 1',number:1,preset:'opencode',state:'idle',pid:12346},
      {id:'old-session-2',panel:'agent-2',name:'Agent 2',number:2,preset:'opencode',state:'exited'}
    ])))
    await app.close();app=undefined
    const reopened=await launch(dir);app=reopened.app
    await reopened.page.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    await expect(reopened.page.getByRole('button',{name:'Settings',exact:true})).toBeVisible()
    await expect(reopened.page.locator('[data-agent-selection-row]')).toHaveCount(0)
    expect(await reopened.page.evaluate(()=>localStorage.getItem('swarm.v1.sessions'))).toBeNull()
  } finally { await app?.close();await rm(dir,{recursive:true,force:true}) }
})

test('closing offers remove-agents-and-close and persists the choice',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'swarm-close-choice-'));let app:ElectronApplication|undefined
  try {
    let opened=await launch(dir);app=opened.app;let {page}=opened
    await createSwarm(page)
    const closed=page.waitForEvent('close')
    await page.evaluate(()=>window.swarm!.window.close())
    const dialog=page.getByRole('alertdialog',{name:'Close the app?',exact:true})
    await expect(dialog).toContainText('4 running agents will stop')
    await dialog.getByRole('button',{name:'Remove agents & close',exact:true}).click()
    await closed;await app.close();app=undefined
    opened=await launch(dir);app=opened.app;page=opened.page
    await expect(page.getByRole('dialog',{name:'Launch Workspace',exact:true})).toBeVisible()
    expect((await page.evaluate(()=>JSON.parse(localStorage.getItem('swarm.v1.projects')!))).current).toBeNull()
    expect(existsSync(process.cwd())).toBe(true)
  } finally { await app?.close();await rm(dir,{recursive:true,force:true}) }
})

test('appearance controls update live tokens and survive app reload',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'swarm-appearance-'));let app:ElectronApplication|undefined
  try {
    const opened=await launch(dir);app=opened.app;const {page}=opened
    await page.getByRole('button',{name:'Skip to Workspace',exact:true}).click()
    await page.getByRole('button',{name:'Settings',exact:true}).click()
    const settings=page.getByRole('dialog',{name:'Settings',exact:true})
    await settings.getByRole('button',{name:'Appearance',exact:true}).click()
    // A preset writes a whole palette; a custom accent chosen afterwards wins.
    await settings.getByRole('button',{name:'Record Red',exact:true}).click()
    await settings.getByLabel('Accent & focus',{exact:true}).fill('#35aaff')
    await settings.getByRole('button',{name:'Experimental',exact:true}).click()
    await settings.getByRole('switch',{name:'Dithered surface texture',exact:true}).check()
    const pref=await page.evaluate(()=>JSON.parse(localStorage.getItem('swarm.v1.preferences')!))
    expect(pref).toMatchObject({accentColor:'#35aaff',dithering:true})
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('swarm.v1.body')!))).toBe('rec')
    expect(await page.evaluate(()=>getComputedStyle(document.querySelector('[data-astryx-theme]')!).getPropertyValue('--color-accent').trim())).toBe('#35aaff')
    await settings.getByRole('button',{name:'Close settings',exact:true}).click();await page.reload()
    await page.getByRole('button',{name:'Skip to Workspace',exact:true}).click();await page.getByRole('button',{name:'Settings',exact:true}).click()
    const reopened=page.getByRole('dialog',{name:'Settings',exact:true});await reopened.getByRole('button',{name:'Appearance',exact:true}).click()
    expect(await page.evaluate(()=>document.documentElement.getAttribute('data-theme'))).toBe('rec')
    await expect(reopened.getByLabel('Accent & focus',{exact:true})).toHaveValue('#35aaff')
    await reopened.getByRole('button',{name:'Experimental',exact:true}).click()
    await expect(reopened.getByRole('switch',{name:'Dithered surface texture',exact:true})).toBeChecked()
  } finally { await app?.close();await rm(dir,{recursive:true,force:true}) }
})
