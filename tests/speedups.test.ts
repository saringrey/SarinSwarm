import { describe, expect, it } from 'vitest'
import { commandArgs } from '../src/main/pty-manager'
import { validateSpawn } from '../src/main/validation'
import { captureCaps, captureConstraints, captureRate } from '../src/renderer/lib/automation'
import { beat } from '../src/renderer/lib/ambient'

describe('starting an agent directly', () => {
  it('runs the program from a login, interactive shell and leaves a shell behind', () => {
    const args = commandArgs('/bin/zsh', 'claude --model opus', 'darwin')!
    expect(args.slice(0, 3)).toEqual(['-l', '-i', '-c'])
    expect(args[3].split('\n')).toEqual(['trap : INT', 'claude --model opus', 'while [ -n "$(jobs -s)" ]; do fg; done', 'trap - INT', "exec '/bin/zsh' -l"])
    expect(commandArgs("/opt/it's/zsh", 'gemini', 'darwin')![3].split('\n').at(-1)).toBe("exec '/opt/it'\\''s/zsh' -l")
  })
  it('keeps the command on a line of its own, so a trailing comment cannot swallow the shell', () => {
    expect(commandArgs('/bin/zsh', 'aider # with notes', 'linux')![3].split('\n')[1]).toBe('aider # with notes')
  })
  it('keeps the typed start for Windows and shells it does not know', () => {
    expect(commandArgs('C:\\Windows\\System32\\cmd.exe', 'claude', 'win32')).toBeUndefined()
    expect(commandArgs('/bin/zsh', 'claude', 'win32')).toBeUndefined()
    expect(commandArgs('/bin/bash', 'claude', 'darwin')).toBeUndefined()
    expect(commandArgs('/usr/local/bin/fish', 'claude', 'darwin')).toBeUndefined()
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

describe('the decoration beat', () => {
  const beats = (hz: number, offset: number) => new Set(Array.from({ length: hz }, (_, frame) => beat(offset + frame * 1000 / hz))).size
  it('gives 30 draws a second on a 120 Hz and on a 60 Hz display', () => {
    expect(beats(120, 3)).toBe(30)
    expect(beats(60, 11)).toBe(30)
  })
  it('lands separate animations on the same frames', () => {
    const frames = Array.from({ length: 120 }, (_, frame) => 5 + frame * 1000 / 120)
    const draws = (start: number) => { let last = -1; return frames.slice(start).filter(time => { const changed = beat(time) !== last; last = beat(time); return changed }) }
    // An animation that starts a few frames late still draws on the first one's frames.
    expect(draws(0)).toEqual(expect.arrayContaining(draws(3).slice(1)))
  })
})
