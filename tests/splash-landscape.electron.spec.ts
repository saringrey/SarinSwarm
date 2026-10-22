import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('valley animation pauses, respects motion preferences, and survives graphics loss', async () => {
  const home = await mkdtemp(join(tmpdir(), 'swarm-valley-'))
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
    const setup = page.getByRole('dialog', { name: 'Launch Workspace' })
    await expect(setup.getByText('A PLACE TO BEGIN', { exact: true })).toHaveCount(0)
    await expect(page.getByText('One workspace. Many possibilities.', { exact: true })).toHaveCount(0)
    await expect(setup.getByRole('heading', { name: 'Sarin’s Swarm', exact: true })).toBeVisible()
    const scene = setup.locator('[data-splash-landscape]')
    const canvas = scene.locator('canvas')
    await expect(scene).toHaveAttribute('data-scene-state', 'animated')
    expect(await scene.locator('img').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth >= 1600)).toBe(true)
    const frame = Number(await canvas.getAttribute('data-scene-frame'))
    await expect.poll(async () => Number(await canvas.getAttribute('data-scene-frame'))).toBeGreaterThan(frame)
    const changes = await canvas.evaluate((node: HTMLCanvasElement) => {
      const gl = node.getContext('webgl')!
      const program = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram
      const clock = gl.getUniformLocation(program, 'time')!
      const currentTime = gl.getUniform(program, clock) as number
      const pixels = (time: number, y: number) => {
        gl.uniform1f(clock, time)
        gl.drawArrays(gl.TRIANGLES, 0, 6)
        const data = new Uint8Array(160 * 40 * 4)
        gl.readPixels(Math.floor(node.width * .2), y, 160, 40, gl.RGBA, gl.UNSIGNED_BYTE, data)
        return data
      }
      const grassBefore = pixels(0, 12)
      const grassAfter = pixels(2, 12)
      const lightBefore = pixels(0, Math.floor(node.height * .6))
      const lightAfter = pixels(9.4, Math.floor(node.height * .6))
      gl.uniform1f(clock, currentTime)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
      return {
        foreground: grassAfter.filter((value, i) => i % 4 !== 3 && Math.abs(value - grassBefore[i]) > 2).length,
        sunlight: lightAfter.filter((value, i) => i % 4 !== 3 && Math.abs(value - lightBefore[i]) > 2).length,
        error: gl.getError()
      }
    })
    expect(changes.error).toBe(0)
    expect(changes.foreground).toBeGreaterThan(100)
    expect(changes.sunlight).toBeGreaterThan(100)
    await page.screenshot({ path: 'docs/valley-splash.png' })
    await setup.getByRole('button', { name: 'Pause landscape', exact: true }).click()
    await expect(scene).toHaveAttribute('data-scene-state', 'still')
    await expect(canvas).toBeHidden()
    await setup.getByRole('button', { name: 'Resume landscape', exact: true }).click()
    await expect(scene).toHaveAttribute('data-scene-state', 'animated')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(scene).toHaveAttribute('data-scene-state', 'still')
    await expect(canvas).toBeHidden()
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(scene).toHaveAttribute('data-scene-state', 'animated')
    const loss = await canvas.evaluateHandle((node: HTMLCanvasElement) => node.getContext('webgl')!.getExtension('WEBGL_lose_context')!)
    await loss.evaluate(extension => extension.loseContext())
    await expect(scene).toHaveAttribute('data-scene-state', 'fallback')
    await expect(canvas).toBeHidden()
    await expect(scene.locator('img')).toBeVisible()
    await loss.evaluate(extension => extension.restoreContext())
    await expect(scene).toHaveAttribute('data-scene-state', 'animated')
    const restoredFrame = Number(await canvas.getAttribute('data-scene-frame'))
    await expect.poll(async () => Number(await canvas.getAttribute('data-scene-frame'))).toBeGreaterThan(restoredFrame)
    await loss.dispose()
    await setup.getByRole('button', { name: 'Start agents', exact: true }).click()
    await expect(setup.getByRole('alert')).toContainText('Select a project directory')
    for (const [width, height] of [[1480, 960], [900, 640], [720, 640]]) {
      await app.evaluate(({ BrowserWindow }, size) => {
        const window = BrowserWindow.getAllWindows()[0]
        window.setMinimumSize(600, 500)
        window.setSize(size[0], size[1])
      }, [width, height])
      await expect(setup.getByRole('button', { name: 'Start agents', exact: true })).toBeInViewport()
      expect(await setup.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    }
    await page.evaluate(() => localStorage.setItem('swarm.v1.preferences', JSON.stringify({ reducedMotion: true })))
    await page.reload()
    await expect(scene).toHaveAttribute('data-scene-state', 'still')
    await expect(canvas).toBeHidden()
    await setup.getByRole('button', { name: 'Skip to Workspace', exact: true }).click()
    await expect(setup).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await app.close()
    await rm(home, { recursive: true, force: true })
  }
})
