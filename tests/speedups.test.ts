import { describe, expect, it } from 'vitest'
import { commandArgs } from '../src/main/pty-manager'
import { validateSpawn } from '../src/main/validation'
import { captureCaps, captureConstraints, captureRate } from '../src/renderer/lib/automation'

describe('starting an agent directly', () => {
  it('runs the program from a login, interactive shell and leaves a shell behind', () => {
    expect(commandArgs('/bin/zsh', 'claude --model opus', 'darwin')).toEqual(['-l', '-i', '-c', "claude --model opus; exec '/bin/zsh' -l"])
    expect(commandArgs('/usr/local/bin/fish', 'codex', 'linux')?.[3]).toBe("codex; exec '/usr/local/bin/fish' -l")
    expect(commandArgs("/opt/it's/bash", 'gemini', 'darwin')?.[3]).toBe("gemini; exec '/opt/it'\\''s/bash' -l")
  })
  it('keeps the typed start for Windows and shells it does not know', () => {
    expect(commandArgs('C:\\Windows\\System32\\cmd.exe', 'claude', 'win32')).toBeUndefined()
    expect(commandArgs('/bin/zsh', 'claude', 'win32')).toBeUndefined()
    expect(commandArgs('/usr/bin/nu', 'claude', 'darwin')).toBeUndefined()
  })
  it('accepts a single-line command and rejects control characters', () => {
    expect(validateSpawn({ id: 'agent-1', command: "claude --model 'opus'" })).toEqual({ id: 'agent-1', command: "claude --model 'opus'" })
    for (const command of ['a\nb', 'a\rb', 'a\0b', 'a\x1bb', 'x'.repeat(8193), 12]) expect(() => validateSpawn({ id: 'agent-1', command })).toThrow()
  })
})

describe('mirror capture rate', () => {
  const idle = { input: true, selected: true, engaged: false, resting: false }
  it('is full rate only while the mirror is being used', () => {
    expect(captureRate({ ...idle, engaged: true })).toBe(captureCaps.interactingFps)
    expect(captureRate({ ...idle, engaged: true, input: false })).toBe(captureCaps.watchingFps)
    expect(captureRate({ ...idle, engaged: true, selected: false })).toBe(captureCaps.restingFps)
  })
  it('watches the selected pane at 30 and everything else at 15', () => {
    expect(captureRate(idle)).toBe(30)
    expect(captureRate({ ...idle, selected: false })).toBe(15)
    expect(captureRate({ ...idle, resting: true })).toBe(15)
  })
  it('keeps using a mirror at full rate even when decoration rests', () => {
    expect(captureRate({ ...idle, engaged: true, resting: true })).toBe(60)
  })
  it('passes the three rates through and treats anything else as watching', () => {
    for (const fps of [15, 30, 60]) expect(captureConstraints(800, 600, fps).frameRate).toEqual({ ideal: fps, max: fps })
    expect(captureConstraints(800, 600, 24).frameRate).toEqual({ ideal: 30, max: 30 })
    expect(captureConstraints(800, 600).frameRate).toEqual({ ideal: 30, max: 30 })
  })
})
