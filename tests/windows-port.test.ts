import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cmdShimScript, launchCommand } from '../src/main/provider-scan'
import { treeKillArgs } from '../src/main/orchestrator'
import { parseResourceSample, WINDOWS_SAMPLE_SCRIPT } from '../src/main/resource-sample'
import { keyLabel } from '../src/renderer/lib/platform'
import pkg from '../package.json'

const npmShim = `@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0

IF EXIST "%dp0%\\node.exe" (
  SET "_prog=%dp0%\\node.exe"
) ELSE (
  SET "_prog=node"
  SET PATHEXT=%PATHEXT:;.JS;=;%
)

endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*
`

describe('Windows CLI launch', () => {
  it('finds the script behind an npm .cmd shim', () => {
    expect(cmdShimScript('C:\\npm\\codex.cmd', npmShim)).toMatch(/node_modules[\\/]@openai[\\/]codex[\\/]bin[\\/]codex\.js$/)
    expect(cmdShimScript('C:\\npm\\old.cmd', '@"%~dp0\\node_modules\\old\\cli.js" %*')).toMatch(/old[\\/]cli\.js$/)
  })
  it('refuses a batch file that is not a shim instead of running prompts through cmd.exe', () => {
    expect(cmdShimScript('C:\\x\\evil.bat', '@echo %1')).toBeUndefined()
    const dir = mkdtempSync(join(tmpdir(), 'shim-'))
    writeFileSync(join(dir, 'tool.bat'), '@echo %1')
    expect(() => launchCommand(join(dir, 'tool.bat'), ['hi'], { PATH: '' }, 'win32')).toThrow(/batch script/)
  })
  it('runs an npm shim with node and keeps every argument separate', () => {
    const dir = mkdtempSync(join(tmpdir(), 'shim-'))
    writeFileSync(join(dir, 'codex.cmd'), npmShim)
    writeFileSync(join(dir, 'node.exe'), '')
    const launch = launchCommand(join(dir, 'codex.cmd'), ['exec', 'a "quoted" & prompt'], { PATH: '' }, 'win32')
    expect(launch.command).toBe(join(dir, 'node.exe'))
    expect(launch.args[0]).toMatch(/codex\.js$/)
    expect(launch.args.slice(1)).toEqual(['exec', 'a "quoted" & prompt'])
  })
  it('leaves executables and other platforms alone', () => {
    expect(launchCommand('C:\\bin\\claude.exe', ['-p'], {}, 'win32')).toEqual({ command: 'C:\\bin\\claude.exe', args: ['-p'] })
    expect(launchCommand('/usr/local/bin/codex', ['exec'], {}, 'darwin')).toEqual({ command: '/usr/local/bin/codex', args: ['exec'] })
  })
})

describe('Windows process control', () => {
  it('kills the whole tree, forcefully', () => {
    expect(treeKillArgs(1234)).toEqual(['/PID', '1234', '/T', '/F'])
  })
  it('reads the Windows counter output with the shared parser', () => {
    expect(WINDOWS_SAMPLE_SCRIPT).toContain('Win32_PerfFormattedData_PerfProc_Process')
    const sample = parseResourceSample('10 4 2 1000\r\n11 10 30 500\r\n12 99 50 50\r\n', 10, 1, 'Windows scope')
    expect(sample).toMatchObject({ cpuPercent: 32, memoryBytes: 1500 * 1024, scope: 'Windows scope' })
  })
})

describe('Windows interface', () => {
  it('labels modifier keys for the platform', () => {
    expect(keyLabel('⌘', 'win32')).toBe('Ctrl')
    expect(keyLabel('⇧', 'win32')).toBe('Shift')
    expect(keyLabel('K', 'win32')).toBe('K')
    expect(keyLabel('⌘', 'darwin')).toBe('⌘')
  })
})

describe('Windows packaging', () => {
  it('builds a per-user x64 NSIS installer without the macOS helper', () => {
    const build = pkg.build as Record<string, any>
    expect(build.win.target).toEqual([{ target: 'nsis', arch: ['x64'] }])
    expect(build.win.icon).toBe('build/icon.ico')
    expect(build.nsis.perMachine).toBe(false)
    expect(build.extraResources).toBeUndefined()
    expect(build.mac.extraResources[0].filter).toEqual(['swarm-control', 'capture-pointer.node'])
    expect(build.asarUnpack).toContain('node_modules/node-pty/**/*')
  })
})

describe('Windows tray glyph', () => {
  it('turns the black template mark white and keeps its shape', async () => {
    vi.mock('electron', () => ({ app: {}, Menu: {}, nativeImage: {}, Notification: class {}, Tray: class {} }))
    const { whitenBgra } = await import('../src/main/status-surface')
    expect([...whitenBgra(Buffer.from([0, 0, 0, 200, 0, 0, 0, 0]))]).toEqual([255, 255, 255, 200, 255, 255, 255, 0])
  })
})

describe('Windows terminal shell', () => {
  it('lets PowerShell run local npm shims, and leaves cmd and Unix shells alone', async () => {
    vi.mock('node-pty', () => ({}))
    const { defaultShellArgs } = await import('../src/main/pty-manager')
    expect(defaultShellArgs('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', 'win32')).toEqual(['-NoLogo', '-ExecutionPolicy', 'RemoteSigned'])
    expect(defaultShellArgs('C:\\Windows\\system32\\cmd.exe', 'win32')).toEqual([])
    expect(defaultShellArgs('/bin/zsh', 'darwin')).toEqual(['-l'])
  })
})

describe('Windows window mirroring', () => {
  it('runs the Windows helper and needs no OS permission grants', async () => {
    vi.mock('electron', () => ({ app: {}, Menu: {}, nativeImage: {}, Notification: class {}, Tray: class {}, desktopCapturer: {}, shell: {}, systemPreferences: {} }))
    const { helperName, NativeControl } = await import('../src/main/native-control')
    expect(helperName('win32')).toBe('swarm-control.exe')
    expect(helperName('darwin')).toBe('swarm-control')
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'win32' })
    try { expect(await new NativeControl().permissions()).toEqual({ screen: 'granted', accessibility: true }) }
    finally { Object.defineProperty(process, 'platform', platform) }
  })
  it('packages the Windows helper', () => {
    const build = pkg.build as Record<string, any>
    expect(build.win.extraResources).toEqual([{ from: 'build/native', to: 'native', filter: ['swarm-control.exe'] }])
  })
})
