import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'

test('quiet header keeps window controls on the left and notes persist in the sidebar', async () => {
  const userData = await mkdtemp(tmpdir() + '/swarm-header-')
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined))
  env.SWARM_TEST_USER_DATA = userData
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({ args: ['out/main/index.js', '--mute-audio'], env })
  const page = await app.firstWindow(), errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.evaluate(() => {
      localStorage.setItem('swarm.v1.preferences', JSON.stringify({navigation:'expanded',scratchpadVisible:true,checklistVisible:true,timerVisible:true}))
      localStorage.setItem('swarm.v1.notes.scratch', JSON.stringify('A saved thought'))
    })
    await page.reload()
    await page.getByRole('button', {name:'Skip to Workspace',exact:true}).click()
    const header = page.locator('[data-workspace-header]')
    const controls = header.locator('[data-window-controls]')
    await expect(controls.getByRole('button')).toHaveCount(3)
    expect(await controls.getByRole('button').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))))
      .toEqual(['Close window','Minimize window','Maximize window'])
    const projectSwitcher = header.locator('[data-project-switcher]')
    expect((await controls.boundingBox())!.x).toBeLessThan((await projectSwitcher.boundingBox())!.x)
    await expect(header.locator('[data-header-audio]')).toHaveCount(0)
    await expect(header.getByRole('button', {name:'Add agent',exact:true})).toHaveCount(0)
    await expect(page.getByRole('button', {name:'START SWARM',exact:true})).toHaveCount(0)
    const rail = page.getByRole('navigation', {name:'Agents',exact:true})
    await expect(rail.getByText('Notes',{exact:true})).toBeVisible()
    await expect(rail.getByText('Checklist',{exact:true})).toHaveCount(0)
    await expect(rail.getByText('Focus timer',{exact:true})).toHaveCount(0)
    const notes = rail.getByRole('textbox', {name:'Project notes',exact:true})
    await expect(notes).toHaveValue('A saved thought')
    await notes.fill('Keep the workspace quiet.')
    await rail.getByRole('button', {name:'Add agent',exact:true}).click()
    await page.getByRole('menuitem', {name:'Local shell',exact:true}).click()
    await expect(page.getByRole('region', {name:'Agent 1 terminal',exact:true})).toBeVisible()
    await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(920,720))
    expect(await header.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    await expect(rail.getByRole('button', {name:'Settings',exact:true})).toBeInViewport()
    await page.reload()
    await page.getByRole('button', {name:'Skip to Workspace',exact:true}).click()
    await expect(notes).toHaveValue('Keep the workspace quiet.')
    await rail.getByRole('button', {name:'Settings',exact:true}).click()
    const settings = page.getByRole('dialog', {name:'Settings',exact:true})
    await settings.getByRole('button', {name:'Sidebar & widgets',exact:true}).click()
    await expect(settings.getByRole('switch', {name:'Show notes',exact:true})).toBeChecked()
    await expect(settings.getByRole('switch', {name:/Show checklist|Show focus timer/})).toHaveCount(0)
    await expect(settings.getByRole('combobox', {name:'Header audio display',exact:true})).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(userData, {recursive:true,force:true})
  }
})
