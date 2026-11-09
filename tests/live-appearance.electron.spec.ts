import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function launchAppearanceApp() {
  const home = await mkdtemp(join(tmpdir(), 'swarm-live-appearance-'))
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), SWARM_TEST_USER_DATA: home }
  delete env.ELECTRON_RUN_AS_NODE
  try {
    const app = await electron.launch({ args: ['out/main/index.js'], env })
    return { app, home }
  } catch (error) {
    await rm(home, { recursive: true, force: true })
    throw error
  }
}

test('launcher night mode persists and built-in and custom shaders render', async () => {
  const { app, home } = await launchAppearanceApp()
  try {
    const page = await app.firstWindow()
    const launcher = page.getByRole('dialog', { name: 'Launch Workspace' })
    const nightMode = launcher.getByRole('button', { name: 'Night mode', exact: true })
    const backdrop = page.locator('[data-twilight-backdrop]')
    const scene = backdrop.locator('[data-splash-landscape]')
    const start = launcher.getByRole('button', { name: 'Start', exact: true })
    await expect(nightMode).toHaveAttribute('aria-pressed', 'false')
    await nightMode.click()
    await expect(nightMode).toHaveAttribute('aria-pressed', 'true')
    await expect(launcher).toHaveAttribute('data-splash-night', 'true')
    await expect(scene).toHaveAttribute('data-landscape-light', 'moon')
    await expect(scene.locator('img')).toHaveAttribute('src', /forest-valley/)
    await expect(start).toHaveCSS('background-color', 'rgb(41, 35, 65)')

    await page.evaluate(() => {
      const key = 'swarm.v1.preferences'
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
      localStorage.setItem(key, JSON.stringify({ ...saved, shaderStyle: 'ghost', launchIntro: false }))
    })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.reload()
    await expect(nightMode).toHaveAttribute('aria-pressed', 'true')
    const shader = backdrop.locator('[data-splash-shader][data-shader-style="ghost"]')
    const canvas = shader.locator('canvas')
    await expect(shader).toHaveAttribute('data-shader-status', 'webgl2')
    await expect.poll(async () => Number(await canvas.getAttribute('data-shader-frame'))).toBeGreaterThan(0)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(shader).toHaveAttribute('data-shader-status', 'reduced-motion')
    await expect(scene).toHaveAttribute('data-scene-state', 'still')

    await nightMode.click()
    await expect(backdrop).toHaveCount(0)
    await expect(launcher.locator('[data-landscape-light="sun"]')).toBeVisible()
    await nightMode.click()
    const sharedScene = await scene.elementHandle()
    await launcher.getByRole('button', { name: 'Skip', exact: true }).click()
    await expect(launcher).toHaveCount(0)
    await expect(scene).toBeVisible()
    expect(await sharedScene?.evaluate(node => node.isConnected)).toBe(true)
    await expect(page.getByRole('region', { name: 'Workspace', exact: true })).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(page.locator('#astryx-app-shell-main:visible')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(shader).toBeVisible()
    await page.getByRole('button', { name: 'Open live shader settings' }).click()
    const selectShader = page.getByRole('combobox', { name: 'Shader field', exact: true })
    await selectShader.click()
    await page.getByRole('option', { name: 'Starscape', exact: true }).click()
    await expect(backdrop.locator('[data-shader-style="stars"]')).toHaveAttribute('data-shader-status', 'reduced-motion')
    await selectShader.click()
    await page.getByRole('option', { name: 'Custom GLSL', exact: true }).click()
    const source = page.getByRole('textbox', { name: 'GLSL shader source' })
    await source.fill('invalid shader')
    await page.getByRole('button', { name: 'Apply shader', exact: true }).click()
    await expect(page.locator('[data-shader-editor] [role="alert"]')).toBeVisible()
    const valid = 'vec3 shade(vec2 uv, float time, vec2 pointer, float audio, vec3 tint) { return vec3(uv, audio); }'
    await source.fill(valid)
    await page.getByRole('button', { name: 'Preview draft', exact: true }).click()
    await expect(page.getByRole('img', { name: 'Live shader preview' }).locator('[data-shader-style="custom"]')).toHaveAttribute('data-shader-status', 'reduced-motion')
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('swarm.v1.preferences')!).shaderSource)).not.toBe(valid)
    await page.getByRole('button', { name: 'Apply shader', exact: true }).click()
    await expect(page.locator('[data-shader-editor] [role="alert"]')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('swarm.v1.preferences')!).shaderSource)).toBe(valid)
    await expect(backdrop.locator('[data-shader-style="custom"]')).toHaveAttribute('data-shader-status', 'reduced-motion')
  } finally {
    await app.close()
    await rm(home, { recursive: true, force: true })
  }
})

test('agent wallpaper applies to the selected terminal and survives reopening customization', async () => {
  const { app, home } = await launchAppearanceApp()
  try {
    const page = await app.firstWindow()
    const setup = page.getByRole('dialog', { name: 'Launch Workspace' })
    await setup.getByRole('textbox', { name: 'Project directory' }).fill(home)
    await setup.getByRole('button', { name: '2 agents', exact: true }).click()
    await setup.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(setup).toHaveCount(0, { timeout: 20_000 })
    const first = page.getByRole('region', { name: 'Agent 1 terminal', exact: true })
    const second = page.getByRole('region', { name: 'Agent 2 terminal', exact: true })
    const customize = async () => {
      await first.getByRole('button', { name: 'Agent 1 pane options' }).click()
      await page.getByRole('menuitem', { name: 'Agent customization', exact: true }).click()
      return page.getByRole('dialog', { name: 'Agent 1 customization', exact: true })
    }
    const dialog = await customize()
    const picker = dialog.getByRole('group', { name: 'Pane wallpaper' })
    await picker.getByRole('button', { name: 'Moonlit Grid', exact: true }).click()
    const wallpaper = first.locator('.pane-terminal-surface [data-pane-wallpaper="grid"]')
    await expect(wallpaper).toBeVisible()
    const strength = dialog.getByRole('slider', { name: 'Wallpaper visibility' })
    await strength.focus()
    await strength.press('ArrowLeft')
    await expect(wallpaper).toHaveCSS('opacity', '0.95')
    await expect(second.locator('.pane-terminal-surface [data-pane-wallpaper]')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Save & apply' }).click()
    await expect(dialog).toHaveCount(0)
    const reopened = await customize()
    await expect(reopened.getByRole('button', { name: 'Moonlit Grid', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(reopened.getByRole('slider', { name: 'Wallpaper visibility' })).toHaveValue('95')
  } finally {
    await app.close()
    await rm(home, { recursive: true, force: true })
  }
})
