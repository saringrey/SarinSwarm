import { test, expect, _electron as electron, type Page, type Locator } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function launchWorkspace(page: Page): Promise<void> {
  const setup = page.getByRole('dialog', { name: "Launch Workspace" })
  await setup.getByRole('textbox', { name: 'Project directory', exact: true }).fill(process.cwd())
  await setup.getByRole('button', { name: '4 agents', exact: true }).click()
  await setup.getByRole('button', { name: 'Start agents', exact: true }).click()
  await expect(setup).toHaveCount(0, { timeout: 20_000 })
}

async function metrics(element: Locator) {
  return element.evaluate(element => {
    const style = getComputedStyle(element)
    return { size: parseFloat(style.fontSize), family: style.fontFamily, line: parseFloat(style.lineHeight) }
  })
}

async function expectNearInstant(element: Locator): Promise<void> {
  const seconds = await element.evaluate(node => parseFloat(getComputedStyle(node).transitionDuration.split(',')[0]))
  expect(seconds).toBeLessThanOrEqual(0.0001)
}

test('workspace typography uses one compact hierarchy across shell and panes', async () => {
  const home = await mkdtemp(join(tmpdir(), 'swarm-type-'))
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), SWARM_TEST_USER_DATA: home }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await (process.env.SWARM_PACKAGED_EXECUTABLE
    ? electron.launch({ executablePath: process.env.SWARM_PACKAGED_EXECUTABLE, args: [], env })
    : electron.launch({ args: ['out/main/index.js'], env }))
  const page = await app.firstWindow()
  try {
    await launchWorkspace(page)
    await page.screenshot({path:'docs/spring-active-workspace.png'})
    const project = await metrics(page.locator('[data-project-switcher]'))
    const runtime = await metrics(page.getByRole('combobox', { name: 'Agent 1 runtime', exact: true }))
    const brief = await metrics(page.getByRole('textbox', { name: 'Agent 1 brief', exact: true }))
    const pane = await metrics(page.getByRole('region', { name: 'Agent 1 terminal', exact: true }))
    expect(project.size).toBeGreaterThanOrEqual(10)
    expect(project.size).toBeLessThanOrEqual(18)
    expect(runtime.family).toBe(brief.family)
    expect(Math.abs(runtime.size - brief.size)).toBeLessThanOrEqual(2)
    for (const control of [runtime, brief, pane]) {
      expect(control.size).toBeGreaterThanOrEqual(10)
      expect(control.size).toBeLessThanOrEqual(18)
      expect(control.line).toBeGreaterThanOrEqual(control.size)
    }
  } finally {
    await app.close()
    await rm(home, { recursive: true, force: true })
  }
})

test('project and launcher buttons use hard edges without moving or delaying activation', async () => {
  const home = await mkdtemp(join(tmpdir(), 'swarm-hover-'))
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), SWARM_TEST_USER_DATA: home }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await (process.env.SWARM_PACKAGED_EXECUTABLE
    ? electron.launch({ executablePath: process.env.SWARM_PACKAGED_EXECUTABLE, args: [], env })
    : electron.launch({ args: ['out/main/index.js'], env }))
  const page = await app.firstWindow()
  try {
    const setup = page.getByRole('dialog', { name: "Launch Workspace" })
    const create = setup.getByRole('button', { name: 'Create New', exact: true })
    const open = setup.getByRole('button', { name: 'Open Existing', exact: true })
    await expect(create).toHaveAttribute('data-metal-button', 'text')
    await expect(open).toHaveAttribute('aria-pressed', 'true')
    await expect(setup.locator('[data-setup-surface]')).toHaveCSS('transform', 'none')
    // Rows slide in after the panel opens; measure once they have settled.
    await setup.evaluate(node => Promise.all(node.getAnimations({ subtree: true }).filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished)))
    const before = await create.boundingBox()
    const idleBackground = await create.evaluate(node => getComputedStyle(node).backgroundColor)
    await create.hover()
    expect(await create.boundingBox()).toEqual(before)
    await expect(create).toHaveCSS('border-radius', '6px')
    await expect(create).toHaveCSS('border-width', '1px')
    await expect.poll(() => create.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(idleBackground)
    await create.click()
    await expect(setup.getByRole('textbox', { name: 'New project name', exact: true })).toBeVisible()
    await open.focus()
    await open.press('Enter')
    await expect(open).toHaveAttribute('aria-pressed', 'true')
    await expect(create).toHaveAttribute('aria-pressed', 'false')
    await expect(setup.getByRole('textbox', { name: 'New project name', exact: true })).toHaveCount(0)
    await launchWorkspace(page)
    const windowControls = page.locator('[data-window-controls] [data-metal-icon-button]')
    await expect(windowControls).toHaveCount(3)
    for (let index = 0; index < await windowControls.count(); index++) {
      const control = windowControls.nth(index)
      await expect(control).toHaveCSS('opacity', '1')
      await expect(control).toHaveCSS('filter', 'none')
      await expect(control).toHaveCSS('border-radius', '6px')
      await expect(control.locator('svg')).toHaveCSS('opacity', '1')
    }
    const runtime = page.getByRole('combobox', { name: 'Agent 1 runtime', exact: true })
    await expect(runtime.locator('xpath=..')).toHaveCSS('border-radius', '6px')
    const project = page.locator('[data-project-switcher]')
    await expect(project).toHaveAttribute('data-metal-button', 'text')
    const projectBackground = await project.evaluate(node => getComputedStyle(node).backgroundColor)
    await project.hover()
    await expect(project).toHaveCSS('border-width', '1px')
    await expect.poll(() => project.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(projectBackground)
    await project.click()
    await expect(setup).toBeVisible()
    await setup.getByRole('button', { name: 'Skip to Workspace', exact: true }).click()
    await page.keyboard.press('Meta+Shift+k')
    const launcher = page.getByRole('dialog', { name: 'Open macOS app' })
    await launcher.getByRole('radio', { name: 'Agents', exact: true }).click()
    const tile = launcher.getByRole('button', { name: 'Add Local shell', exact: true })
    await expect(tile).toHaveAttribute('data-metal-button', 'tile')
    await expect(tile).toHaveCSS('border-radius', '6px')
    const tileBackground = await tile.evaluate(node => getComputedStyle(node).backgroundColor)
    await tile.hover()
    await expect(tile).toHaveCSS('border-width', '1px')
    await expect.poll(() => tile.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(tileBackground)
    await tile.click()
    await expect(launcher).toHaveCount(0)
    await expect(page.getByRole('combobox', { name: 'Agent 5 runtime', exact: true })).toBeVisible()
  } finally {
    await app.close()
    await rm(home, { recursive: true, force: true })
  }
})

test('square buttons respect reduced motion and disabled actions stay inert', async () => {
  const home = await mkdtemp(join(tmpdir(), 'swarm-hover-motion-'))
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), SWARM_TEST_USER_DATA: home }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await (process.env.SWARM_PACKAGED_EXECUTABLE
    ? electron.launch({ executablePath: process.env.SWARM_PACKAGED_EXECUTABLE, args: [], env })
    : electron.launch({ args: ['out/main/index.js'], env }))
  const page = await app.firstWindow()
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const setup = page.getByRole('dialog', { name: "Launch Workspace" })
    const launch = setup.getByRole('button', { name: 'Start agents', exact: true })
    await expect(setup).toHaveAttribute('data-launch-screen', 'true')
    await expectNearInstant(launch)
    await setup.getByRole('button', { name: 'Skip to Workspace', exact: true }).click()
    const addAgent = page.getByRole('button', { name: 'Add agent', exact: true })
    await expect(addAgent).toHaveCSS('border-width', '1px')
    await expect(addAgent).toHaveCSS('border-radius', '6px')
    const run = page.locator('[data-mission-deck]').getByRole('button', { name: 'Run task', exact: true })
    await expect(run).toBeDisabled()
    await expect(run).toHaveAttribute('data-metal-button', 'text')
    await expectNearInstant(run)
    const disabledShadow = await run.evaluate(node => getComputedStyle(node).boxShadow)
    await run.hover({ force: true })
    await expect(run).toHaveCSS('box-shadow', disabledShadow)
  } finally {
    await app.close()
    await rm(home, { recursive: true, force: true })
  }
})

test('launchpad adapts to window sizes and startup preferences persist', async () => {
  const home = await mkdtemp(join(tmpdir(), 'swarm-compact-'))
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), SWARM_TEST_USER_DATA: home }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await (process.env.SWARM_PACKAGED_EXECUTABLE
    ? electron.launch({ executablePath: process.env.SWARM_PACKAGED_EXECUTABLE, args: [], env })
    : electron.launch({ args: ['out/main/index.js'], env }))
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    const setup = page.getByRole('dialog', { name: "Launch Workspace" })
    await expect(setup).toHaveAttribute('data-launch-screen', 'true')
    expect(await setup.evaluate(node => !!node.closest('dialog'))).toBe(false)
    await expect(page.locator('#swarm-workspace')).toBeHidden()
    const scene = setup.locator('[data-splash-landscape]')
    await expect(scene).toHaveAttribute('data-scene-state', 'animated')
    await expect.poll(async () => Number(await scene.locator('canvas').getAttribute('data-scene-frame'))).toBeGreaterThan(0)
    await expect(setup.getByRole('heading', { name: 'Sarin’s Swarm', exact: true })).toBeVisible()
    await expect(setup.getByRole('heading', { name: 'Launch Workspace', exact: true })).toHaveCount(0)
    for (const [width, height] of [[1480, 960], [900, 640]]) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size as [number, number]), [width, height])
      await expect(setup.getByRole('button', { name: 'Start agents', exact: true })).toBeInViewport()
      const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
      expect(await setup.boundingBox()).toEqual({ x: 0, y: 0, ...viewport })
      const main = (await setup.locator('[data-splash-main]').boundingBox())!
      expect(main.x).toBeLessThanOrEqual(1)
      expect(main.y).toBeGreaterThanOrEqual(40)
      expect(main.width).toBeGreaterThanOrEqual(viewport.width - 1)
      expect(main.height).toBeGreaterThanOrEqual(viewport.height - 70)
      const surface = (await setup.locator('[data-setup-surface]').boundingBox())!
      expect(surface.width).toBeGreaterThanOrEqual(340)
      expect(surface.width).toBeLessThanOrEqual(650)
      expect(surface.x + surface.width).toBeLessThan(viewport.width)
      expect(surface.y + surface.height).toBeLessThanOrEqual(viewport.height)
      expect(await setup.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const launch = setup.getByRole('button', { name: 'Start agents', exact: true })
    await expectNearInstant(launch)
    await launch.click()
    await expect(setup.getByRole('alert')).toContainText('Select a project directory to launch.')
    await setup.getByRole('textbox', { name: 'Project directory', exact: true }).fill(process.cwd())
    await setup.getByRole('button', { name: '4 agents', exact: true }).click()
    await setup.getByRole('button', { name: 'Customize agents', exact: true }).click()
    await expect(setup.getByRole('combobox', { name: 'Agent 2 runtime', exact: true })).toBeVisible()
    await setup.locator('[data-splash-look="ice"]').click()
    await setup.getByRole('textbox', { name: 'Agent 2 brief', exact: true }).fill('Map the critical path')
    await launch.click()
    await expect(setup).toHaveCount(0, { timeout: 20_000 })
    await expect(page.getByRole('textbox', { name: 'Agent 2 brief', exact: true })).toHaveValue('Map the critical path')
    await expect(page.locator('[data-project-path]')).toContainText(process.cwd())
    const firstPane = page.getByRole('region', { name: 'Agent 1 terminal', exact: true })
    const firstPaneColors = await firstPane.evaluate(node => {
      const style = getComputedStyle(node)
      return { edge: style.borderInlineStartColor, glow: style.boxShadow }
    })
    expect(firstPaneColors.edge).toBe('rgb(156, 236, 255)')
    expect(firstPaneColors.glow).not.toBe('none')
    const composer = page.locator('[data-mission-deck]')
    await expect(composer.getByText('TASKING', { exact: true })).toBeVisible()
    const brief = composer.getByRole('textbox', { name: 'Task instructions', exact: true })
    await expect(brief).toHaveAttribute('rows', '1')
    expect((await brief.boundingBox())!.height).toBeGreaterThanOrEqual(18)
    await expect(composer.getByRole('button', { name: '/plan', exact: true })).toBeVisible()
    await expect(composer.getByRole('button', { name: 'Run task', exact: true })).toBeDisabled()
    const composerBounds = (await page.locator('[data-dispatch-dock]').boundingBox())!
    const paneBounds = (await firstPane.boundingBox())!
    expect(composerBounds.y).toBeLessThan(paneBounds.y)
    await brief.fill('Map the critical path')
    await composer.getByRole('button', { name: '/plan', exact: true }).click()
    await expect(brief).toHaveValue('/plan Map the critical path')
    await composer.getByRole('button', { name: '/plan', exact: true }).click()
    await expect(brief).toHaveValue('Map the critical path')
    const agentRoute = composer.getByRole('button', { name: 'Route to Agent 2', exact: true })
    await agentRoute.click()
    await expect(agentRoute).toHaveAttribute('aria-pressed', 'true')
    await expect(brief).toHaveValue('Map the critical path @agent-2 ')
    await composer.getByRole('button', { name: 'All agents', exact: true }).click()
    await expect(brief).toHaveValue('Map the critical path')
    await expect(composer.getByRole('button', { name: 'All agents', exact: true })).toHaveAttribute('aria-pressed', 'true')
    // The shortcut hint is read to screen readers rather than printed in the header.
    await expect(composer.locator('#mission-instructions-hint')).toHaveText('⌘ / Ctrl + Enter to launch')

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    let settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await settings.getByRole('textbox', { name: 'Find a setting', exact: true }).fill('font')
    await expect(settings.getByRole('button', { name: 'Terminal', exact: true })).toBeVisible()
    await expect(settings.getByRole('button', { name: 'Automation', exact: true })).toHaveCount(0)
    await settings.getByRole('textbox', { name: 'Find a setting', exact: true }).fill('')
    await settings.getByRole('button', { name: 'Setup experience', exact: true }).click()
    const startup = settings.getByLabel('Show project setup on launch', { exact: true })
    await startup.uncheck()
    await page.reload()
    await expect(page.locator('#swarm-workspace')).toBeVisible()
    await expect(page.getByRole('dialog', { name: "Launch Workspace" })).toHaveCount(0)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await settings.getByRole('button', { name: 'Setup experience', exact: true }).click()
    await expect(settings.getByLabel('Show project setup on launch', { exact: true })).not.toBeChecked()
    await settings.getByRole('button', { name: 'macOS apps', exact: true }).click()
    await expect(settings.getByRole('button', { name: 'Refresh access', exact: true })).toBeVisible()
    await settings.getByRole('button', { name: 'About', exact: true }).click()
    await expect(settings.getByText(/^Version · \d/)).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(home, { recursive: true, force: true })
  }
})
