import { test, expect, _electron as electron, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runtimeRotation } from '../src/renderer/lib/sessions'

/**
 * Acceptance for the cockpit as it is built now: a launch screen that walks
 * welcome, connect and compose, then starts the selected agents.
 *
 * Everything asserted here is read back out of the app. Nothing asserts a count
 * that a machine happens to produce — the agent runtime a grid is given depends
 * on which CLIs are on this PATH, and the providers a scan finds depend on what
 * this machine has signed in to — so those are asserted by shape (more than one
 * distinct runtime, at most as many as the rotation holds) or by reading the
 * app's own count back. A test that hard-codes this machine's CLIs would pass
 * here and fail on every other machine, which is worse than no test.
 */

let app: ElectronApplication
let page: Page
let userData: string
const errors: string[] = []
/**
 * Serial, because the cockpit is one workspace: each test starts from the state
 * the one before it left behind. Retried once, because Chromium under
 * automation intermittently loses its renderer outright — the window closes and
 * every later call fails on a page that is gone. That is the harness losing its
 * camera, not the cockpit misbehaving, and a serial block re-runs from a fresh
 * launch, so the retry restores a known starting point instead of guessing one.
 * No assertion is relaxed to earn a pass; the same twelve run either way.
 */
test.describe.configure({ mode: 'serial', retries: 1 })

function envFor(home: string): Record<string, string> {
  const env: Record<string, string> = { SWARM_TEST_USER_DATA: home }
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

async function launch(): Promise<void> {
  const env = envFor(userData)
  app = await (process.env.SWARM_PACKAGED_EXECUTABLE
    ? electron.launch({ executablePath: process.env.SWARM_PACKAGED_EXECUTABLE, args: [], env })
    : electron.launch({ args: ['out/main/index.js'], env }))
  app.process().on('exit',(code,signal)=>console.log('Electron process exit:',{code,signal}))
  app.process().stderr?.on('data',chunk=>{
    for (const line of String(chunk).split('\n')) if (/FATAL|crash/i.test(line)) console.log('Electron crash diagnostic:',line)
  })
  page = await app.firstWindow()
  page.on('crash',()=>console.log('Electron renderer crashed'))
  page.on('pageerror', error => errors.push(error.message))
  // The cockpit asks before replacing a workspace that has sessions running.
  // That guard is real behaviour, so the suite answers it rather than having
  // every rebuild silently swallowed by an auto-dismissed dialog.
  page.on('dialog', dialog => void dialog.accept())
  await expect(page.locator('[data-launch-screen]').or(page.getByText('Sarin Swarm', { exact: true })).filter({ visible: true })).toBeVisible({ timeout: 20000 })
}

/** A second Electron instance with its own profile, for first-run assertions. */
async function launchFresh(): Promise<{ app: ElectronApplication; page: Page; home: string }> {
  const home = await mkdtemp(join(tmpdir(), 'sarins-first-run-'))
  const fresh = await electron.launch({ args: ['out/main/index.js'], env: envFor(home) })
  const freshPage = await fresh.firstWindow()
  freshPage.on('dialog', dialog => void dialog.accept())
  return { app: fresh, page: freshPage, home }
}

const setup = (target: Page) => target.getByRole('dialog', { name: "Sarin's Swarm setup" })

/** A settings or setup nav entry, whether the design system renders it as a link or a button. */
const navItem = (scope: Locator, name: string) => scope.locator('a, button').filter({ hasText: new RegExp(`^${name}$`) })

/**
 * A capture, with the camera's own bad days accounted for.
 *
 * Chromium's compositor intermittently refuses to hand back a frame — it logs
 * "SharedImageManager::ProduceSkia: Trying to Produce a Skia representation
 * from a non-existent mailbox" — and under a burst of them the capture never
 * returns. That is a property of the screenshot pipeline, not of the cockpit,
 * and a user never asks for forty frames a second. So the shot is retried.
 * Every assertion on the captured pixels still runs on whatever comes back;
 * nothing here looks the picture over, it only takes it again if the camera
 * blinked.
 */
async function shoot(target: Page, options: Parameters<Page['screenshot']>[0] = {}): Promise<Buffer> {
  let last: unknown
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await target.screenshot({ timeout: 15000, ...options }) }
    catch (error) { last = error }
  }
  throw last
}

/** The design system's Selector is a button plus a listbox, not a native select.
    Each option carries a label and a description, so it is matched on text.

    The listbox animates in, and a scan that finishes underneath can re-render it
    away between opening and clicking. That is the interface behaving normally, so
    the choice is made by retrying — a dismissed listbox is closed and opened
    again — rather than by trusting the first shot to land. */
async function pick(page: Page, scope: Page | Locator, combobox: string, option: string): Promise<void> {
  const trigger = scope.getByRole('combobox', { name: combobox }).or(scope.getByRole('button', { name: combobox, exact: true }))
  for (let attempt = 0; attempt < 3; attempt++) {
    await trigger.click()
    const choice = page.getByRole('option').filter({ hasText: option }).first()
    try {
      await choice.waitFor({ state: 'visible', timeout: 5000 })
      await choice.click({ timeout: 5000 })
      return
    } catch { await page.keyboard.press('Escape') }
  }
  throw new Error(`Could not choose “${option}” in ${combobox}.`)
}

/** What the dock has actually saved, read back from the app's own store. */
async function savedPanels(target: Page): Promise<{ terminals: number; runtimes: string[] }> {
  return target.evaluate(() => {
    const path = (JSON.parse(localStorage.getItem('swarm.v1.projects') ?? '{}') as { current?: { path?: string } }).current?.path ?? 'scratch'
    const panels = Object.values((JSON.parse(localStorage.getItem(`swarm.v1.lastLayout.${path}`) ?? '{}') as { panels?: Record<string, { params?: { kind?: string; preset?: string } }> }).panels ?? {})
    return {
      terminals: panels.filter(panel => panel.params?.kind === 'terminal').length,
      runtimes: [...new Set(panels.filter(panel => panel.params?.kind === 'terminal').map(panel => panel.params?.preset ?? ''))].filter(Boolean)
    }
  })
}

/** The dock persists on a 400ms debounce, so a reading taken right after an
    action can still be the previous arrangement. Two agreeing samples 250ms
    apart are not enough — a pending debounce can look settled that long — so
    the value has to hold steady across a window wider than the debounce. */
const DEBOUNCE_MS = 400
const SETTLE_SAMPLES = 3
/** Wide enough that a pending debounce cannot hide inside a single gap. */
const SETTLE_GAP_MS = DEBOUNCE_MS + 100

async function stableTerminals(target: Page): Promise<number> {
  let previous = (await savedPanels(target)).terminals
  let agrees = 1
  for (let attempt = 0; attempt < 40 && agrees < SETTLE_SAMPLES; attempt++) {
    await target.waitForTimeout(SETTLE_GAP_MS)
    const current = (await savedPanels(target)).terminals
    agrees = current === previous ? agrees + 1 : 1
    previous = current
  }
  return previous
}

const BRIEF_ONE = 'Brief delivered by the acceptance suite'
const BRIEF_TWO = 'Second agent brief from the suite'

test.beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), 'sarins-swarm-electron-'))
  await launch()
})
test.afterAll(async () => {
  await app?.close()
  if (userData) await rm(userData, { recursive: true, force: true })
})

test('a first run walks welcome, connect, then compose', async () => {
  const dialog = setup(page)
  await expect(dialog).toBeVisible({ timeout: 20000 })

  // 1 — Welcome. It asks where the work is, because a swarm with no directory
  // has nothing to run in, and it will not continue without an answer.
  await expect(dialog.getByText('Setup swarm', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(dialog.getByText('Choose a project directory to continue.', { exact: true })).toBeVisible()
  await dialog.getByRole('textbox', { name: /Project directory/ }).fill(process.cwd())
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click()

  // 2 — Connect. The scan runs by itself, so the step arrives pre-answered.
  await expect(dialog.getByText('Choose your agents', { exact: true })).toBeVisible({ timeout: 15000 })
  // The scan runs by itself, so the step can still be working when it arrives.
  // Wait for the count it ends on rather than sampling a scan in progress.
  const summary = dialog.getByRole('status').filter({hasText:/providers ·/}).first()
  await expect(summary).toHaveText(/\d+ providers · \d+ connected/, { timeout: 30000 })
  const counts = (await summary.innerText()).match(/(\d+) providers · (\d+) connected/)
  expect(counts, `scan summary read "${await summary.innerText()}"`).not.toBeNull()
  expect(Number(counts![1])).toBeGreaterThan(0)
  // Everything discovered is connected by default: a first run should end in a
  // working swarm, not in a decision nobody asked for.
  expect(Number(counts![2])).toBe(Number(counts![1]))
  await expect(dialog.getByText('HARNESSES', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Add provider', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Re-scan' })).toBeVisible()

  // 3 — Compose. How many, on what, and for what.
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(dialog.getByText('Compose your workspace', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: 'Agent 1 brief' })).toBeVisible()
  await dialog.getByRole('spinbutton', { name: 'Number of agents' }).fill('2')

  // Local shells are chosen for both agents: they are the runtime that
  // is certain to have a prompt on any machine, so the brief-delivery test below
  // is about the cockpit and not about whether a vendor's CLI is installed.
  await pick(page, dialog, 'Pane 1 program', 'Local shell')
  await pick(page, dialog, 'Pane 2 program', 'Local shell')
  await dialog.getByRole('textbox', { name: 'Agent 1 brief' }).fill(BRIEF_ONE)
  await dialog.getByRole('textbox', { name: 'Agent 2 brief' }).fill(BRIEF_TWO)
  await dialog.getByRole('button', { name: 'START SWARM' }).click()

  // The composed swarm is the workspace: two agents running, briefs attached.
  await expect(dialog).toHaveCount(0, { timeout: 20000 })
  await expect(page.getByRole('combobox', { name: 'Agent 1 runtime' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Agent 2 runtime' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Agent 1 brief' })).toHaveValue(BRIEF_ONE)
  await expect(page.getByRole('textbox', { name: 'Agent 2 brief' })).toHaveValue(BRIEF_TWO)
  await expect(page.getByRole('button', { name: 'Agent 1 restart', exact: true })).toBeVisible()
})

test('a composed brief is typed into the shell once it has a prompt', async () => {
  const output = page.evaluate(() => new Promise<string>(resolve => {
    let text = ''
    const off = window.swarm!.pty.onData(event => { text += event.data })
    setTimeout(() => { off(); resolve(text) }, 12000)
  }))
  await page.getByRole('button', { name: 'Agent 1 restart', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Agent 1 restart', exact: true })).toBeVisible({ timeout: 15000 })
  expect(await output).toContain(BRIEF_ONE)
  await page.getByRole('button', { name: 'Agent 1 pane options', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Stop session', exact: true }).click()
  // Tearing a real process down and offering to start it again is not instant.
  await expect(page.getByRole('button', { name: 'Agent 1 launch', exact: true })).toBeVisible({ timeout: 15000 })
})

test('a session is a real pty: keystrokes go in, close takes it down', async () => {
  await page.getByRole('button', { name: 'Agent 2 restart', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Agent 2 restart', exact: true })).toBeVisible({ timeout: 15000 })
  const output = page.evaluate(() => new Promise<string>(resolve => {
    let text = ''
    const off = window.swarm!.pty.onData(event => { text += event.data })
    setTimeout(() => { off(); resolve(text) }, 2500)
  }))
  const terminal = page.getByRole('region', { name: 'Agent 2 terminal', exact: true })
  await terminal.getByRole('textbox', { name: 'Terminal input', exact: true }).fill("printf 'DIRECT-KEYSTROKES-OK\\n'")
  await terminal.getByRole('textbox', { name: 'Terminal input', exact: true }).press('Enter')
  expect(await output).toContain('DIRECT-KEYSTROKES-OK')

  // Closing the panel must kill the shell, not leave it running unowned.
  const sessionId = page.evaluate(() => new Promise<string>(resolve => {
    const off = window.swarm!.pty.onData(event => { off(); resolve(event.id) })
  }))
  await page.getByRole('button', { name: 'Agent 2 restart', exact: true }).click()
  const id = await sessionId
  await page.getByRole('button', { name: 'Close Agent 2', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Agent 2 terminal', exact: true })).toHaveCount(0)
  await expect.poll(() => page.evaluate(async session => {
    try { await window.swarm!.pty.write({ id: session, data: '' }); return false } catch { return true }
  }, id)).toBe(true)
})

test('the rail answers which project, which agents, and how many are working', async () => {
  const rail = page.getByRole('navigation', { name: 'Agents' })
  await expect(rail).toBeVisible()
  if (await rail.getByRole('button', { name: 'Expand sidebar', exact: true }).isVisible()) await rail.getByRole('button', { name: 'Expand sidebar', exact: true }).click()
  // Every agent in the workspace is listed once, by index and runtime, and the
  // footer's count is the same number. What is mounted is read rather than
  // assumed: closing a panel is a dismissal, and the rail stops claiming it.
  const rows = rail.getByRole('button', { name: /^\d\d\s/ })
  const mounted = await rows.count()
  expect(mounted).toBeGreaterThan(0)
  await expect(rows.first()).toContainText('01')
  await expect(rail.getByRole('button', { name: `sarinswarm ${mounted}`, exact: true })).toHaveAttribute('aria-expanded','true')
  await expect(rail.getByText(`0/${mounted} active · 0 apps`, { exact: true })).toBeVisible()

  // Revealing an agent brings its panel forward rather than starting anything.
  await page.getByRole('button', { name: 'Agent 1 launch', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Agent 1 restart', exact: true })).toBeVisible({ timeout: 15000 })
  await expect(rail.getByText(`1/${mounted} active · 0 apps`, { exact: true })).toBeVisible()
  await rows.first().click()
  await expect(page.getByRole('region', { name: 'Agent 1 terminal', exact: true })).toBeVisible()

  // Adding an agent adds it to the workspace and to the rail, and numbering
  // continues after the swarm the project was composed with rather than reusing
  // an index that an earlier dismissal left behind.
  const composed = await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('swarm.v1.projects') ?? '{}') as { current?: { agents?: unknown[] } }
    return stored.current?.agents?.length ?? 0
  })
  expect(composed).toBeGreaterThanOrEqual(mounted)
  await page.getByRole('button', { name: 'Add agent', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Local shell', exact: true }).click()
  await expect(page.getByRole('combobox', { name: `Agent ${composed + 1} runtime` })).toBeVisible({ timeout: 15000 })
  await expect(rows).toHaveCount(mounted + 1)
  await expect(rail.getByText(`1/${mounted + 1} active · 0 apps`, { exact: true })).toBeVisible()
})

test('arrangement lives in settings, and what is on screen is what is saved', async () => {
  const before = await stableTerminals(page)
  await page.getByRole('button', { name: 'Settings' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await navItem(dialog, 'Layout Defaults').click()
  await dialog.getByRole('button', { name: 'Split right', exact: true }).click()
  // Rebuilding the workspace ends the visit, so the dialog is not left open.
  await expect(dialog).toHaveCount(0)
  await expect.poll(async () => (await savedPanels(page)).terminals).toBe(before + 1)
  await page.getByRole('button', { name: 'Settings' }).first().click()
  await navItem(dialog, 'Layout Defaults').click()
  await dialog.getByRole('button', { name: 'New tab', exact: true }).click()
  // A new tab shares its group's strip, so its pane is mounted but not on
  // screen; what matters is that the arrangement grew, and the saved layout is
  // where that is recorded.
  await expect(dialog).toHaveCount(0)
  await expect.poll(async () => (await savedPanels(page)).terminals).toBe(before + 2)
  await page.getByRole('button', { name: 'Settings' }).first().click()
  await navItem(dialog, 'Saved layouts').click()
  await dialog.getByRole('textbox', { name: 'Layout preset name' }).fill('Acceptance cockpit')
  await dialog.getByRole('button', { name: 'Save layout', exact: true }).click()
  await expect(page.locator('[role=status]').filter({ hasText: 'Saved layout: Acceptance cockpit' })).toBeVisible()
  // Naming a layout records where things are; it does not rebuild the
  // workspace, so the visit continues and the name is listed as something that
  // can be loaded again.
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Load Acceptance cockpit', exact: true })).toBeVisible()
  expect(await stableTerminals(page)).toBe(before + 2)
  await dialog.getByRole('button', { name: 'Close settings' }).click()
  await expect(dialog).toHaveCount(0)
})

test('the grid builder assigns the CLIs this machine actually has', async () => {
  await page.getByRole('button', { name: 'Settings' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await navItem(dialog, 'Layout Defaults').click()
  await dialog.getByRole('spinbutton', { name: 'Columns' }).fill('3')
  await dialog.getByRole('spinbutton', { name: 'Rows' }).fill('3')
  await dialog.getByRole('button', { name: 'Build grid', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  // Nine panes were built, but the ninth sits below the fold on a window this
  // size, so the rail — which is always on screen — is what has to say the
  // swarm was composed. Visibility of a single off-screen pane proves nothing.
  const rail = page.getByRole('navigation', { name: 'Agents' })
  const rows = rail.getByRole('button', { name: /^\d\d\s/ })
  await expect(rows).toHaveCount(9)
  await expect(rail.getByRole('button', { name:'sarinswarm 9',exact:true })).toHaveAttribute('aria-expanded','true')
  await expect(rail.getByText('0/9 active · 0 apps', { exact:true })).toBeVisible()
  // Nine agents, rotated across the runtimes the scan found: more than one, and
  // never more than the rotation holds. A hard-coded list would rot the moment a
  // machine gains or loses a CLI.
  await expect.poll(async () => (await savedPanels(page)).terminals).toBe(9)
  const saved = await savedPanels(page)
  expect(saved.runtimes.length).toBeGreaterThan(1)
  expect(saved.runtimes.length).toBeLessThanOrEqual(runtimeRotation.length)
})

test('providers can be added by hand, refused when unsafe, and removed', async () => {
  await page.getByRole('button', { name: 'Settings' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await navItem(dialog, 'Connections').click()
  await expect(dialog.getByText('macOS access', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Add provider', exact: true }).click()
  await dialog.getByRole('textbox', { name: 'Provider name' }).fill('Acceptance gateway')
  await dialog.getByRole('textbox', { name: 'Provider API key' }).fill('')
  await dialog.getByRole('button', { name: 'Save provider', exact: true }).click()
  // An empty key is refused in the form's own live region, so the reason is
  // next to the field that caused it rather than only in a toast somewhere.
  await expect(dialog.getByRole('alert').filter({hasText:/API key|HTTPS/i})).toContainText('That does not look like an API key.')
  await dialog.getByRole('textbox', { name: 'Provider API key' }).fill('sk-acceptance-0123456789')
  await dialog.getByRole('textbox', { name: /Provider base URL/ }).fill('http://example.com')
  await dialog.getByRole('button', { name: 'Save provider', exact: true }).click()
  await expect(dialog.getByRole('alert').filter({hasText:/API key|HTTPS/i})).toContainText('https URL, or a loopback address')
  await dialog.getByRole('textbox', { name: /Provider base URL/ }).fill('https://example.com')
  await dialog.getByRole('button', { name: 'Save provider', exact: true }).click()

  await expect(dialog.getByText('Acceptance gateway').first()).toBeVisible({ timeout: 10000 })
  // What comes back is a fingerprint and a name — never the key itself.
  const shown = await dialog.innerText()
  expect(shown).toContain('Acceptance gateway')
  expect(shown).not.toContain('sk-acceptance-0123456789')
  expect(shown.length).toBeLessThan(4000)
  await page.getByRole('button', { name: /^Remove Acceptance gateway$/ }).click()
  await expect(dialog.getByText('Acceptance gateway')).toHaveCount(0, { timeout: 10000 })
  await page.getByRole('button', { name: 'Close settings' }).click()
})

test('widgets stay in the left rail through layouts and keep playback alive when hidden', async () => {
  await page.getByRole('button', { name: 'Settings' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await navItem(dialog, 'Layout Defaults').click()
  await dialog.getByRole('button', { name: 'Swarm matrix', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const rail=page.getByRole('navigation',{name:'Agents'})
  await rail.getByRole('button',{name:'Expand Spectrum',exact:true}).click()
  await expect(rail.getByRole('region',{name:'Spectrum',exact:true})).toBeVisible()
  await expect(rail.getByRole('region',{name:'Media deck',exact:true})).toHaveCount(0)
  await expect(rail.getByRole('textbox',{name:'Project notes',exact:true})).toBeVisible()
  await expect(page.locator('#swarm-workspace .widget')).toHaveCount(0)

  // And the analyser is a real analyser: an audio file has to produce lit pixels.
  const rate = 22050, samples = rate * 6, wav = Buffer.alloc(44 + samples * 2)
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.floor(Math.sin(i * 440 * Math.PI * 2 / rate) * 9000), 44 + i * 2)
  await page.locator('.widget:not(.gif-panel) input[type=file]').setInputFiles({ name: 'acceptance-tone.wav', mimeType: 'audio/wav', buffer: wav })
  await expect(rail.getByRole('region',{name:'Spectrum',exact:true}).getByText('Live',{exact:true})).toBeVisible()
  await expect.poll(() => page.locator('canvas[aria-label="Live audio frequency spectrum"]').evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    let lit = 0
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 1] > 140 && pixels[i] > 80) lit++
    return lit
  })).toBeGreaterThan(20)
  const player=page.locator('audio'),time=await player.evaluate(node=>(node as HTMLAudioElement).currentTime)
  await page.getByRole('button',{name:'Collapse Spectrum',exact:true}).click()
  await page.keyboard.press('Meta+b')
  await expect(rail).toBeHidden()
  await expect.poll(()=>player.evaluate(node=>(node as HTMLAudioElement).currentTime)).toBeGreaterThan(time)
  await page.keyboard.press('Meta+b')
  await rail.getByRole('button',{name:'Expand Spectrum',exact:true}).click()
  await page.getByRole('button', { name: 'Stop audio capture' }).click()
  await expect(rail.getByRole('region',{name:'Spectrum',exact:true}).getByText('Idle',{exact:true})).toBeVisible()
})

test('a broadcast reaches every running agent', async () => {
  // Two sessions, so "every" means every: the deck has to write to each running
  // session, not only the focused one. The agents are whatever this project was
  // composed with, so they are discovered rather than hard-coded.
  const names = await page.getByRole('button', { name: /^Agent \d+ launch$/ }).evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label') ?? ''))
  const chosen = names.slice(0, 2)
  expect(chosen.length).toBe(2)
  // Both sessions run a plain shell. A full-screen agent harness redraws itself
  // and eats the echo, so bytes can only be observed end to end in a shell —
  // and which harness a swarm lands on is the machine's business, not this
  // test's. The precondition is set here rather than assumed.
  const numbers = chosen.map(name => Number(name.replace(/\D+/g, '')))
  for (const number of numbers) {
    await pick(page, page, `Agent ${number} runtime`, 'Local shell')
    await expect(page.getByRole('combobox', { name: `Agent ${number} runtime` })).toContainText('Local shell')
  }
  for (const name of chosen) {
    await page.getByRole('button', { name }).click()
    await expect(page.getByRole('button', { name: name.replace(' launch', ' restart') })).toBeVisible({ timeout: 15000 })
  }
  const output = page.evaluate(() => new Promise<Record<string, string>>(resolve => {
    const seen: Record<string, string> = {}
    const off = window.swarm!.pty.onData(event => { seen[event.id] = `${seen[event.id] ?? ''}${event.data}` })
    setTimeout(() => { off(); resolve(seen) }, 6000)
  }))
  await page.getByRole('radio', {name:'Broadcast',exact:true}).click()
  await expect(page.getByRole('switch', { name: 'Broadcast to all' })).toBeChecked()
  await expect(page.getByRole('switch', { name: 'Send Enter' })).toBeChecked()
  await page.getByRole('textbox', { name: 'Broadcast prompt' }).fill("printf 'BROADCAST-OK\\n'")
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const delivered = await output
  const ids = Object.keys(delivered)
  expect(ids.length).toBeGreaterThanOrEqual(2)
  for (const id of ids) expect(delivered[id]).toContain('BROADCAST-OK')
  await page.locator('[role=status]').filter({ hasText: 'Sent to 2 of 2 sessions' }).waitFor()
  for (const name of chosen) {
    await page.getByRole('button', { name: name.replace(' launch', ' pane options'), exact: true }).click()
    await page.getByRole('menuitem', { name: 'Stop session', exact: true }).click()
  }
})

test('a relaunch opens the composed swarm, never the last session', async () => {
  await app.close()
  await launch()
  // Setup is visible on launch, and resuming keeps the composed swarm stopped.
  await expect(setup(page)).toBeVisible()
  await setup(page).getByRole('button', {name:'Resume workspace',exact:true}).click()
  await expect(setup(page)).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Agent 1 runtime' })).toBeVisible()
  // The composed swarm, and nothing that was arranged afterwards.
  await expect(page.getByRole('combobox', { name: 'Agent 1 runtime' })).toContainText('Local shell')
  await expect(page.getByRole('textbox', { name: 'Agent 1 brief' })).toHaveValue(BRIEF_ONE)
  // A real workspace, not an empty shell, and only what the project was composed
  // with — however many agents that turned out to be.
  const composed = await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('swarm.v1.projects') ?? '{}') as { current?: { agents?: unknown[] } }
    return stored.current?.agents?.length ?? 0
  })
  expect(composed).toBeGreaterThan(0)
  const agents = page.getByRole('region', { name: /^Agent \d+ terminal$/ })
  await expect(agents).toHaveCount(composed)

  // The previous arrangement is one deliberate click away.
  await page.getByRole('button', { name: 'Settings' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await navItem(dialog, 'Saved layouts').click()
  await dialog.getByRole('button', { name: 'Resume previous session', exact: true }).click()
  await expect(page.locator('[role=status]').filter({ hasText: 'Resumed the previous session' })).toBeVisible()
  // The whole arrangement comes back, not just the composed swarm.
  await expect.poll(() => agents.count()).toBeGreaterThan(composed)
})

test('a first run can be walked, skipped without ceremony, and returned to', async () => {
  const fresh = await launchFresh()
  try {
    const dialog = setup(fresh.page)
    await expect(dialog).toBeVisible({ timeout: 20000 })
    await expect(dialog.getByText('Setup swarm', { exact: true })).toBeVisible()
    // The steps after the first are not reachable yet.
    await expect(dialog.getByRole('button', { name: 'Continue', exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Set up later' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(fresh.page.getByText('Sarin Swarm', { exact: true })).toBeVisible()
    // Skipped is remembered, and setup comes back on demand. The project
    // switcher in the titlebar is the one place it is offered from: the rail
    // used to carry a second Setup button, and two entrances to one dialog is
    // the duplication this suite now holds us to.
    await fresh.page.getByRole('button', { name: 'Choose project' }).click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Set up later' }).click()
    await expect(dialog).toHaveCount(0)
  } finally {
    await fresh.app.close()
    await rm(fresh.home, { recursive: true, force: true })
  }
})

test('a four-agent grid fills four even quadrants', async () => {
  await page.getByRole('button', { name: 'Settings' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await navItem(dialog, 'Layout Defaults').click()
  await dialog.getByRole('button', { name: 'Build grid' }).click()
  const panes = await Promise.all([1, 2, 3, 4].map(async number => {
    const pane = page.getByRole('region', { name: `Agent ${number} terminal` })
    await expect(pane).toBeVisible()
    return pane.boundingBox()
  }))
  expect(panes.every(Boolean)).toBe(true)
  const [topLeft, topRight, bottomLeft, bottomRight] = panes as NonNullable<typeof panes[number]>[]
  expect(Math.abs(topLeft.x - bottomLeft.x)).toBeLessThan(12)
  expect(Math.abs(topRight.x - bottomRight.x)).toBeLessThan(12)
  expect(Math.abs(topLeft.y - topRight.y)).toBeLessThan(12)
  expect(Math.abs(bottomLeft.y - bottomRight.y)).toBeLessThan(12)
  expect(Math.abs(topLeft.width - bottomLeft.width)).toBeLessThan(12)
  expect(Math.abs(topRight.width - bottomRight.width)).toBeLessThan(12)
  expect(Math.abs(topLeft.height - topRight.height)).toBeLessThan(12)
  expect(Math.abs(bottomLeft.height - bottomRight.height)).toBeLessThan(12)
  await page.getByRole('button',{name:'Dismiss notification',exact:true}).click()
  await shoot(page,{path:'docs/workspace-sidebars.png'})
})

test('the workspace opens a searchable macOS app launcher', async () => {
  if (await setup(page).isVisible()) await setup(page).getByRole('button', { name: 'Set up later' }).click()
  await page.getByRole('button', { name: 'Add agent', exact:true }).click()
  await page.getByRole('menuitem', { name: 'Mac Apps', exact:true }).click()
  const launcher = page.getByRole('dialog', { name: 'Open macOS app' })
  await expect(launcher).toBeVisible()
  await expect(launcher.getByRole('heading', { name: 'Launchpad', exact: true })).toBeVisible()
  await expect(launcher.getByRole('textbox', { name: 'Find an app' })).toBeVisible()
  await expect(launcher.locator('.launcher-item:not(.launcher-add)').first()).toBeVisible({ timeout: 15000 })
  await expect(launcher.getByText('Loading…', { exact: true })).toHaveCount(0, { timeout: 15000 })
  await expect(launcher.getByRole('button', { name: 'Add app' })).toBeVisible()
  await shoot(page, { path: 'docs/app-launcher.png' })
  const installed = await page.evaluate(() => window.swarm!.apps.list())
  expect(installed.length).toBeGreaterThan(0)
  await launcher.getByRole('textbox', { name: 'Find an app' }).fill(installed[0].name)
  await expect(launcher.getByText(installed[0].name, { exact: true })).toBeVisible()
  await launcher.getByRole('button', { name: 'Close app launcher' }).click()
  await expect(launcher).toHaveCount(0)
})

test('the cockpit is drivable from the keyboard, and says so', async () => {
  if (await setup(page).isVisible()) await setup(page).getByRole('button', { name: 'Set up later' }).click()
  const rail = page.getByRole('navigation', { name: 'Agents' })
  const missionCommand = page.getByRole('textbox', {name:'Mission command'})

  // Every one of these used to need a click. Escape closes the topmost dialog,
  // so the order below matters: it has to unwind from the inside out.
  await page.keyboard.press('Meta+Comma')
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Settings' })).toHaveCount(0)

  await page.keyboard.press('Meta+/')
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(sheet).toBeVisible()
  // The sheet is the discovery surface for the layer binding it, so it has to
  // actually name the shortcuts rather than gesture at them.
  await expect(sheet.getByText('Open settings', { exact: true })).toBeVisible()
  await expect(sheet.getByText('Enter or leave focus mode', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)

  await page.keyboard.press('Meta+b')
  await expect(rail).toBeHidden()
  await expect(missionCommand).toBeVisible()
  await page.keyboard.press('Meta+b')
  await expect(rail).toBeVisible()

  // Focus mode takes the chrome away, leaving the panes.
  await page.keyboard.press('Meta+Shift+F')
  await expect(rail).toBeHidden()
  await expect(missionCommand).toHaveCount(0)
  await page.keyboard.press('Meta+Shift+F')
  await expect(rail).toBeVisible()
  await expect(missionCommand).toBeVisible()
})

test('the camera body is choosable, and choosing one actually moves the accent', async () => {
  const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())
  await page.keyboard.press('Meta+Comma')
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await expect(dialog).toBeVisible()
  await navItem(dialog, 'Appearance').click()
  await expect(dialog.getByText('COLOR THEME', { exact: true })).toBeVisible()

  const before = await accent()
  await dialog.getByRole('button', { name: 'Record Red' }).click()
  // Astryx consumes CSS colors; terminal/canvas renderers sample the same cascade.
  await expect.poll(accent).not.toBe(before)
  await expect.poll(accent).toBe('#d9695f')
  await expect(dialog.getByRole('button', { name: 'Record Red' })).toHaveAttribute('aria-pressed', 'true')
  for (const name of ['Black Chrome','Tungsten','Cyanotype','Studio Mono','Record Red']) {
    await dialog.getByRole('button', { name, exact: true }).click()
    const colors = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement)
    return { accent: style.getPropertyValue('--accent').trim(), component: style.getPropertyValue('--color-accent').trim(), ink: style.getPropertyValue('--accent-fg').trim(), componentInk: style.getPropertyValue('--color-on-accent').trim(), icon: style.getPropertyValue('--color-icon-accent').trim(), text: style.getPropertyValue('--color-text-accent').trim(), presetText: style.getPropertyValue('--accent-text').trim(), inline: document.documentElement.style.getPropertyValue('--color-accent') }
    })
    expect(colors.accent).not.toBe('')
    expect(colors.component).toBe(colors.accent)
    expect(colors.componentInk).toBe(colors.ink)
    expect(colors.icon).toBe(colors.accent)
    expect(colors.text).toBe(colors.presetText)
    expect(colors.inline).toBe('')
  }

  // And it survives a reload, which is the whole point of storing it.
  await page.reload()
  await setup(page).getByRole('button',{name:'Resume workspace',exact:true}).click()
  await expect(setup(page)).toHaveCount(0)
  await expect(page.getByRole('textbox',{name:'Mission command'})).toBeVisible()
  await page.keyboard.press('Meta+Comma')
  await expect(page.getByRole('dialog',{name:'Settings'})).toBeVisible()
  await navItem(page.getByRole('dialog', {name:'Settings'}), 'Appearance').click()
  await expect(page.getByRole('button', { name: 'Record Red' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(accent).toBe('#d9695f')
  await page.keyboard.press('Escape')
})

test('the rail filter narrows the swarm to what you are looking for', async () => {
  if (await setup(page).isVisible()) await setup(page).getByRole('button', { name: 'Set up later' }).click()
  const rail = page.getByRole('navigation', { name: 'Agents' })
  const filter = rail.getByRole('textbox', { name: 'Filter agents' })
  await expect(filter).toBeVisible()

  const total = await rail.getByRole('button').filter({ hasNot: page.locator('nothing') }).count()
  expect(total).toBeGreaterThan(0)

  // A number that no agent carries has to say so rather than show everything.
  await filter.fill('99')
  await expect(rail.getByText(/^0 of \d+ shown$/)).toBeVisible()
  await expect(rail.getByText(/No agents match/)).toBeVisible()

  // An agent's own number brings it back, and the count is reported honestly.
  await filter.fill('01')
  await expect(rail.getByText(/^1 of \d+ shown$/)).toBeVisible()
  await expect(rail.getByRole('button', { name: /01/ }).first()).toBeVisible()
  await filter.fill('')
  await expect(filter).toHaveValue('')
  await expect(rail.getByText(/No agents match/)).toHaveCount(0)
})

test('a swarm size builds the most square arrangement that fits it', async () => {
  if (await setup(page).isVisible()) await setup(page).getByRole('button', { name: 'Set up later' }).click()
  await page.keyboard.press('Meta+Comma')
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await expect(dialog).toBeVisible()
  await navItem(dialog, 'Layout Defaults').click()

  // 5 is the case the plain columns/rows builder cannot express: no rectangle of
  // four cells holds five, so the square grid plus one is the whole point.
  await dialog.getByRole('spinbutton', { name: 'Swarm size' }).fill('5')
  await dialog.getByRole('button', { name: 'Build swarm' }).click()
  await expect(dialog).toHaveCount(0)
  expect(await stableTerminals(page)).toBe(5)

  await page.keyboard.press('Meta+Comma')
  await expect(dialog).toBeVisible()
  await navItem(dialog, 'Layout Defaults').click()
  await dialog.getByRole('spinbutton', { name: 'Swarm size' }).fill('3')
  await dialog.getByRole('button', { name: 'Build swarm' }).click()
  await expect(dialog).toHaveCount(0)
  expect(await stableTerminals(page)).toBe(3)
})

test('a layout name is checked where you type it, not only in a toast', async () => {
  await page.keyboard.press('Meta+Comma')
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await expect(dialog).toBeVisible()
  await navItem(dialog, 'Saved layouts').click()

  const name = dialog.getByRole('textbox', { name: 'Layout preset name' })
  await name.fill('suite-layout')
  await dialog.getByRole('button', { name: 'Save layout' }).click()
  await expect(name).toHaveValue('')
  await expect(dialog.getByRole('button', { name: 'Load suite-layout' })).toBeVisible()

  // The same name twice is a mistake the user makes once, and the complaint has
  // to survive long enough to read. A toast clears itself after six seconds and
  // closes with the dialog, so the message is also on the field itself.
  await name.fill('suite-layout')
  await dialog.getByRole('button', { name: 'Save layout' }).click()
  await expect(dialog.getByText('A saved layout already has that name.', { exact: true })).toBeVisible()
  // And the failed save did not quietly add a second entry under that name.
  await expect(dialog.getByRole('button', { name: 'Load suite-layout' })).toHaveCount(1)

  // Enter submits, so the field is not a click-only control.
  await name.fill('suite-layout-entered')
  await name.press('Enter')
  await expect(dialog.getByRole('button', { name: 'Load suite-layout-entered' })).toBeVisible()
})

test('the cockpit has nothing to report and the session still looks right', async () => {
  await shoot(page, { path: 'docs/cockpit.png' })
  expect(errors, `page errors: ${errors.join(' | ')}`).toEqual([])
})
