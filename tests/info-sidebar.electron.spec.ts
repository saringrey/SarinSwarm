import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SwarmRun } from '../src/shared/bridge'

test('minimal workspace keeps agent navigation and task controls accessible', async () => {
  const home = await mkdtemp(join(tmpdir(), 'swarm-minimal-workspace-'))
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), SWARM_TEST_USER_DATA: home }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await (process.env.SWARM_PACKAGED_EXECUTABLE
    ? electron.launch({ executablePath: process.env.SWARM_PACKAGED_EXECUTABLE, args: [], env })
    : electron.launch({ args: ['out/main/index.js'], env }))

  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Skip to Workspace', exact: true }).click()
    await page.evaluate(path => {
      const project = {
        name: 'Sidebar acceptance', path, updatedAt: 1,
        agents: [
          { preset: 'zsh', task: 'Inspect the workspace', custom: '' },
          { preset: 'zsh', task: 'Verify the build', custom: '' },
        ],
      }
      localStorage.setItem('swarm.v1.projects', JSON.stringify({ completed: true, current: project, recent: [project] }))
      localStorage.setItem('swarm.v1.preferences', JSON.stringify({ startup: 'project', startupVersion: 1, navigation: 'expanded', reducedMotion: false }))
    }, home)
    await page.reload()

    await expect(page.locator('[data-project-switcher]')).toContainText('Sidebar acceptance')
    await expect(page.locator('[data-command-center]')).toHaveCount(0)
    await expect(page.locator('.info-sidebar')).toHaveCount(0)
    await expect(page.getByText('SWARM COMMAND CENTER', { exact: true })).toHaveCount(0)
    const composer = page.getByRole('textbox', { name: 'Task instructions' })
    await expect(composer).toBeVisible()
    await expect(composer).toHaveAttribute('placeholder', 'Describe the outcome, constraints, and what good looks like…')

    const navigation = page.locator('[aria-label="Navigation"]')
    await expect(navigation).toBeVisible()
    await page.getByRole('button', { name: 'Toggle navigation' }).click()
    await expect(navigation).toBeHidden()
    await page.getByRole('button', { name: 'Toggle navigation' }).click()
    await expect(navigation).toBeVisible()

    const firstAgent = page.getByRole('button', { name: /01 Local shell/ })
    const secondAgent = page.getByRole('button', { name: /02 Local shell/ })
    await secondAgent.click()
    await expect(page.getByRole('button', { name: 'Agent 2 launch', exact: true })).toBeVisible()
    await firstAgent.click()
    await expect(page.getByRole('button', { name: 'Agent 1 launch', exact: true })).toBeVisible()

    const fixture: SwarmRun = {
      id: 'minimal-shell-fixture', prompt: 'Verify contextual task controls', status: 'running', startedAt: Date.now() - 30000, summary: '',
      events: [{ at: Date.now() - 20000, taskId: 'task-live', type: 'ownership', message: 'Agent 2 claimed Verify deep links' }],
      targets: [
        { id: 'worker-one', name: 'Agent 1', harness: 'zsh', panelId: 'not-an-open-panel-one' },
        { id: 'worker-two', name: 'Agent 2', harness: 'zsh', panelId: 'not-an-open-panel-two' },
      ],
      tasks: [
        { id: 'task-live', title: 'Verify deep links', role: 'builder', targetId: 'worker-two', prompt: 'Check pane routing', dependsOn: ['task-waiting'], status: 'running', output: '', attempts: 1, startedAt: Date.now() - 25000 },
        { id: 'task-waiting', title: 'Check queue ordering', role: 'planner', targetId: 'worker-one', prompt: 'Inspect order', dependsOn: [], status: 'queued', output: '', attempts: 0 },
      ],
    }
    await app.evaluate(({ BrowserWindow }, run) => BrowserWindow.getAllWindows()[0].webContents.send('runs:change', run), fixture)
    const taskPane = page.locator('[aria-label="Verify deep links assignment"]')
    await expect(taskPane).toHaveCount(1)
    await expect(taskPane).toContainText('Check pane routing')
    await expect(page.locator('[data-mission-deck]').getByRole('button', { name: 'Stop', exact: true })).toBeVisible()

    await firstAgent.click()
    await page.getByRole('button', { name: 'Agent 1 launch', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Agent 1 restart', exact: true })).toBeVisible({ timeout: 15_000 })

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await expect(settings).toBeVisible()
    await settings.getByRole('button', { name: 'Close settings', exact: true }).click()
  } finally {
    await app.close()
    await rm(home, { recursive: true, force: true })
  }
})
