import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('current adaptive spring glass, custom colors, hover and motion preferences work across dialogs', async () => {
  const home = await mkdtemp(join(tmpdir(), 'swarm-spring-'))
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), SWARM_TEST_USER_DATA: home }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await (process.env.SWARM_PACKAGED_EXECUTABLE
    ? electron.launch({ executablePath: process.env.SWARM_PACKAGED_EXECUTABLE, args: [], env })
    : electron.launch({ args: ['out/main/index.js'], env }))
  try {
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const setup = page.getByRole('dialog', {name:'Launch Workspace'})
    const panel = setup.locator('[data-setup-surface]')
    const surfaceColor = await panel.evaluate(node => getComputedStyle(node).backgroundColor)
    await expect(panel).toHaveCSS('animation-name', 'splash-open')
    await expect(panel).toHaveCSS('transform', 'none')
    const glass = await panel.evaluate(node => {
      const style = getComputedStyle(node)
      return {background:style.backgroundImage, blur:style.backdropFilter, alpha:style.backgroundColor}
    })
    expect(glass.background).toContain('linear-gradient')
    expect(glass.blur).toContain('blur')
    await expect.poll(() => setup.evaluate(node => node.style.getPropertyValue('--color-splash-panel'))).toContain('color-mix')
    const alpha = await panel.evaluate(node => Number(getComputedStyle(node).backgroundColor.match(/(?:\/|,)\s*([\d.]+)\)$/)?.[1]))
    expect(alpha).toBeGreaterThanOrEqual(.16)
    expect(alpha).toBeLessThanOrEqual(.42)
    const systemReduced = await app.evaluate(({BrowserWindow,systemPreferences}) => {
      const target = BrowserWindow.getAllWindows()[0]
      const original = target.setBounds.bind(target)
      const state = globalThis as typeof globalThis & {presentationAnimations:boolean[]}
      state.presentationAnimations = []
      target.setBounds = (bounds, animate) => {
        state.presentationAnimations.push(!!animate)
        original(bounds,animate)
      }
      return systemPreferences.getAnimationSettings().prefersReducedMotion
    })
    const ornament = await panel.evaluate(async node => {
      const style = getComputedStyle(node, '::before')
      const image = new Image()
      image.src = style.backgroundImage.slice(5, -2)
      await image.decode()
      return {width:image.naturalWidth, opacity:Number(style.opacity), pointerEvents:style.pointerEvents}
    })
    expect(ornament.width).toBeGreaterThan(0)
    expect(ornament.opacity).toBeLessThanOrEqual(.25)
    expect(ornament.pointerEvents).toBe('none')
    await page.screenshot({animations:'disabled',path:'docs/valley-splash.png'})
    await page.getByRole('button', { name: 'Skip to Workspace', exact: true }).click()
    await expect.poll(() => app.evaluate(() => (globalThis as typeof globalThis & {presentationAnimations:boolean[]}).presentationAnimations.at(-1))).toBe(!systemReduced)
    const expectedWidth = await app.evaluate(({screen}) => Math.min(1480, screen.getPrimaryDisplay().workArea.width))
    await expect.poll(() => app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].getBounds().width)).toBe(expectedWidth)
    // The valley photo lives in the sidebar's brand header; the composer stays plain.
    const photo = page.locator('[data-spring-photo="brand"]')
    await expect(photo).toBeVisible()
    expect(await photo.evaluate(node => getComputedStyle(node).backgroundImage)).toContain('forest-valley')
    expect(await photo.evaluate(node => getComputedStyle(node, '::after').animationName)).toBe('spring-light')
    const before = await photo.evaluate(node => getComputedStyle(node, '::after').transform)
    await expect.poll(() => photo.evaluate(node => getComputedStyle(node, '::after').transform)).not.toBe(before)
    const settingsButton = page.locator('[data-brand-actions]').getByRole('button', { name: 'Settings', exact: true })
    await settingsButton.hover()
    await expect.poll(() => settingsButton.evaluate(node => getComputedStyle(node).boxShadow)).not.toBe('none')
    await page.screenshot({animations:'disabled',path:'docs/spring-workspace.png'})
    await settingsButton.click()
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await expect(settings).toHaveAttribute('data-spring-dialog', 'true')
    const settingsColor = await settings.evaluate(node => getComputedStyle(node).backgroundColor)
    expect(settingsColor).not.toBe(surfaceColor)
    await expect(settings.locator('[data-spring-photo="heading"]')).toBeVisible()
    await page.screenshot({animations:'disabled',path:'docs/spring-settings.png'})
    await settings.getByRole('button', {name:'Appearance', exact:true}).click()
    await settings.getByLabel('Panels & menus', {exact:true}).fill('#294235')
    const customSurface = await settings.evaluate(node => getComputedStyle(node).backgroundColor)
    expect(customSurface).not.toBe(settingsColor)
    // The primary action is tinted from the accent, so a new accent visibly recolours it.
    const submitBefore = await page.locator('[data-mission-submit]').evaluate(node => getComputedStyle(node).backgroundColor)
    await settings.getByLabel('Accent & focus', {exact:true}).fill('#35aaff')
    await expect.poll(() => page.locator('[data-mission-submit]').evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(submitBefore)
    await settings.getByRole('button', {name:'Accessibility', exact:true}).click()
    await settings.getByRole('switch', {name:'Reduced motion', exact:true}).click()
    await settings.getByRole('button', {name:'Close settings', exact:true}).click()
    await expect.poll(() => photo.evaluate(node => getComputedStyle(node, '::after').animationName)).toBe('none')
    await expect(settingsButton).toHaveCSS('transition-duration', /^0s(, 0s)*$/)
    await page.reload()
    await expect(panel).not.toHaveCSS('background-color', surfaceColor)
    await expect(panel).toHaveCSS('animation-name', 'none')
    await page.getByRole('button', { name: 'Skip to Workspace', exact: true }).click()
    await expect.poll(() => photo.evaluate(node => getComputedStyle(node, '::after').animationName)).toBe('none')
    await expect.poll(() => app.evaluate(() => (globalThis as typeof globalThis & {presentationAnimations:boolean[]}).presentationAnimations.at(-1))).toBe(false)
    await page.evaluate(() => localStorage.setItem('swarm.v1.preferences', JSON.stringify({reducedMotion:false})))
    await page.reload()
    await page.getByRole('button', { name: 'Skip to Workspace', exact: true }).click()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.locator('[data-project-switcher]').click()
    await expect(panel).toHaveCSS('animation-name', 'none')
    await page.getByRole('button', { name: 'Skip to Workspace', exact: true }).click()
    await expect.poll(() => app.evaluate(() => (globalThis as typeof globalThis & {presentationAnimations:boolean[]}).presentationAnimations.at(-1))).toBe(false)
    await expect.poll(() => photo.evaluate(node => getComputedStyle(node, '::after').animationName)).toBe('none')
    await page.keyboard.press('Meta+Shift+k')
    const launcher = page.getByRole('dialog', {name:'Open macOS app'})
    await expect(launcher).toHaveAttribute('data-spring-dialog', 'true')
    await expect(launcher.locator('[data-spring-photo="heading"]')).toBeVisible()
    await launcher.getByRole('radio', {name:'Agents',exact:true}).click()
    await page.screenshot({animations:'disabled',path:'docs/spring-launcher.png'})
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(home,{recursive:true,force:true})
  }
})
