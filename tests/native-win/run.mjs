// End-to-end check of build/native/swarm-control.exe against a known Win32 window.
// On Windows:  node tests/native-win/run.mjs path\to\receiver.exe
// Elsewhere:   node tests/native-win/run.mjs path/to/receiver.exe --wine
// Build the receiver with: x86_64-w64-mingw32-gcc tests/native-win/receiver.c -o receiver.exe -luser32 -lgdi32
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { readFileSync, existsSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const receiver = resolve(process.argv[2] ?? 'receiver.exe'), wine = process.argv.includes('--wine')
const helper = resolve('build/native/swarm-control.exe')
const run = (exe, options) => wine ? spawn('wine', [exe], options) : spawn(exe, [], options)
const sleep = ms => new Promise(done => setTimeout(done, ms))
const cwd = dirname(receiver), logFile = resolve(cwd, 'receiver.log')
rmSync(logFile, { force: true })
const log = () => existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split(/\r?\n/) : []
async function until(check, what) { for (let i = 0; i < 300; i++) { const hit = log().find(check); if (hit) return hit; await sleep(100) } throw new Error(`receiver never logged ${what}; log: ${log().join(' | ')}`) }

const target = run(receiver, { cwd, stdio: 'ignore' })
const control = run(helper, { stdio: ['pipe', 'pipe', 'inherit'] })
const pending = new Map(); let next = 0
createInterface({ input: control.stdout }).on('line', line => { const response = JSON.parse(line); pending.get(response.requestId)?.(response); pending.delete(response.requestId) })
const ask = request => new Promise(done => { const requestId = ++next; pending.set(requestId, done); control.stdin.write(JSON.stringify({ ...request, requestId }) + '\n') })
const ok = async request => { const response = await ask(request); if (response.error) throw new Error(`${JSON.stringify(request)} → ${response.error}`); return response.result }
const results = []
const step = async (name, body) => { await body(); results.push(name); console.log(`ok  ${name}`) }
// Wine keeps menus inside their own process, so another process can't read them there. Windows can.
const menuStep = (name, body) => wine ? (console.log(`skip ${name} (Wine cannot read another process's menu)`), undefined) : step(name, body)

try {
  await until(line => line === 'ready', 'ready')
  let window
  await step('lists the receiver window with pid, exe and bounds', async () => {
    for (let i = 0; i < 30 && !window; i++) { window = (await ok({ mode: 'windows' })).find(item => item.title === 'Swarm Receiver'); if (!window) await sleep(200) }
    assert.ok(window, 'receiver not listed')
    assert.equal(window.appName, 'receiver')
    assert.ok(window.pid > 0 && window.width > 100 && window.height > 80)
  })
  const base = { mode: 'input', windowId: window.windowId, expectedPid: window.pid }
  await step('maps normalized pointer positions to client pixels', async () => {
    await ok({ ...base, kind: 'pointer', phase: 'down', x: 0.2, y: 0.5, button: 0 }); await ok({ ...base, kind: 'pointer', phase: 'up', x: 0.2, y: 0.5, button: 0 })
    await sleep(700) // past the double-click window
    await ok({ ...base, kind: 'pointer', phase: 'down', x: 0.3, y: 0.6, button: 0 }); await ok({ ...base, kind: 'pointer', phase: 'up', x: 0.3, y: 0.6, button: 0 })
    await until(line => line.startsWith('up') && log().filter(item => item.startsWith('up')).length >= 2, 'two clicks')
    const downs = log().filter(line => line.startsWith('down ')).map(line => line.split(' ').slice(1).map(Number))
    assert.equal(downs.length, 2)
    assert.ok(Math.abs((downs[1][0] - downs[0][0]) - 0.1 * window.width) <= 1.5, `x delta ${downs[1][0] - downs[0][0]} vs ${0.1 * window.width}`)
    assert.ok(Math.abs((downs[1][1] - downs[0][1]) - 0.1 * window.height) <= 1.5, `y delta ${downs[1][1] - downs[0][1]} vs ${0.1 * window.height}`)
  })
  await step('scrolls with a Windows wheel delta', async () => { await ok({ ...base, kind: 'scroll', x: 0.2, y: 0.5, deltaY: 100 }); await until(line => line === 'wheel -120', 'wheel -120') })
  await step('types text into the focused control without focusing the app', async () => { await ok({ ...base, kind: 'text', text: 'hello swarm ✓' }); await until(line => line.startsWith('text hello swarm'), 'typed text') })
  await step('sends a plain key', async () => { await ok({ ...base, kind: 'key', key: 'Backspace' }); await until(line => line === 'text hello swarm ' || line === 'text hello swarm', 'backspace') })
  await step('sends a Ctrl chord by switching to the app and back', async () => {
    await ok({ ...base, kind: 'key', key: 'h', modifiers: ['meta'] })
    await until(line => line === 'menu hello', 'the Ctrl+H accelerator')
  })
  await menuStep('reads the classic menu bar', async () => {
    const items = await ok({ mode: 'menu', windowId: window.windowId, expectedPid: window.pid })
    assert.deepEqual(items.find(item => item.title === 'Say Hello'), { path: [0, 0], label: 'File › Say Hello', title: 'Say Hello', enabled: true })
    assert.equal(items.find(item => item.title === 'Disabled')?.enabled, false)
  })
  await menuStep('runs a menu command', async () => { const before = log().filter(line => line === 'menu hello').length; await ok({ ...base, kind: 'menu', path: [0, 0], text: 'Say Hello' }); await until(() => log().filter(line => line === 'menu hello').length > before, 'menu hello') })
  await menuStep('refuses a disabled menu command', async () => { assert.match((await ask({ ...base, kind: 'menu', path: [0, 2], text: 'Disabled' })).error, /unavailable/) })
  await step('refuses a window that changed owner', async () => { assert.match((await ask({ ...base, expectedPid: window.pid + 1, kind: 'key', key: 'a' })).error, /different app/) })
  await step('resizes the window frame', async () => {
    await ok({ mode: 'resize', windowId: window.windowId, expectedPid: window.pid, width: 500, height: 320 })
    const after = (await ok({ mode: 'windows' })).find(item => item.windowId === window.windowId)
    assert.ok(Math.abs(after.width / after.height - 500 / 320) < 0.05, `got ${after.width}x${after.height}`)
  })
  console.log(`\n${results.length} checks passed`)
} finally { control.stdin.end(); target.kill(); if (wine) spawn('wineserver', ['-k']) }
