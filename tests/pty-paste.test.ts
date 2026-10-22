import { describe, expect, it, vi } from 'vitest'
const spawned: FakePty[] = []
vi.mock('node-pty',()=>({spawn:()=>{ const child=new FakePty(); spawned.push(child); return child }}))
import { PtyManager } from '../src/main/pty-manager'

class FakePty {
  pid = 4242
  writes: string[] = []
  dataHandlers: ((data: string) => void)[] = []
  exitHandlers: ((event: { exitCode: number }) => void)[] = []
  write(data: string) { this.writes.push(data) }
  resize(_cols: number, _rows: number) {}
  kill() {}
  onData(handler: (data: string) => void) { this.dataHandlers.push(handler); return { dispose: () => undefined } }
  onExit(handler: (event: { exitCode: number }) => void) { this.exitHandlers.push(handler); return { dispose: () => undefined } }
}

function manager() {
  const emitted: { channel: string; payload: unknown }[] = []
  const control = new PtyManager((_owner, channel, payload) => emitted.push({ channel, payload }))
  return { control, emitted }
}
function session(control: PtyManager, id = 's1') { return control.spawn(1, { id, cwd: process.cwd(), cols: 80, rows: 24 }) }

describe('terminal input chunking',() => {
  it('writes exactly 64 KiB as a single atomic call',() => {
    const { control } = manager()
    session(control)
    const atom = 'a'.repeat(65536)
    control.write(1, { id: 's1', data: atom })
    const pty = spawned.at(-1)!
    expect(pty.writes).toEqual([atom])
  })
  it('chunks an oversized paste into ordered 64 KiB pieces',() => {
    const { control } = manager()
    session(control)
    // Distinct content per chunk boundary so ordering and slicing are observable.
    const whole = Array.from({ length: 3 }, (_, index) => `${index}-`.repeat(30000)).join('')
    expect(whole.length).toBeGreaterThan(65536)
    control.write(1, { id: 's1', data: whole })
    const pty = spawned.at(-1)!
    expect(pty.writes.length).toBeGreaterThan(1)
    for (const piece of pty.writes) expect(piece.length).toBeLessThanOrEqual(65536)
    expect(pty.writes.join('')).toBe(whole)
  })
  it('rejects non-string input as before',() => {
    const { control } = manager()
    session(control)
    expect(() => control.write(1, { id: 's1', data: 42 })).toThrow('Invalid terminal input')
  })
})
