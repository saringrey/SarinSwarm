import { describe, expect, it } from 'vitest'
import { dimensions, record, sessionId, validateSpawn } from '../src/main/validation'

describe('PTY IPC validation', () => {
  it('accepts typed shell requests', () => {
    expect(validateSpawn({ id: 'agent-1', shell: '/bin/sh', cwd: '/tmp', args: ['-l'], env: { TEST: 'yes' }, cols: 100, rows: 30 })).toEqual({ id: 'agent-1', shell: '/bin/sh', cwd: '/tmp', args: ['-l'], env: { TEST: 'yes' }, cols: 100, rows: 30 })
    expect(validateSpawn({ id: 'agent-2' })).toEqual({ id: 'agent-2' })
  })
  it('rejects invalid session IDs and payloads', () => {
    for (const value of [null, [], 'agent']) expect(() => record(value)).toThrow()
    for (const id of ['../shell', '', 'a b', 'a'.repeat(81), '\0']) expect(() => sessionId(id)).toThrow()
  })
  it('bounds dimensions', () => {
    expect(dimensions(2, 1)).toEqual({ cols: 2, rows: 1 })
    for (const pair of [[1,1], [501,20], [80,301], [1.5,20], ['80',20], [80,0]]) expect(() => dimensions(...pair as [unknown,unknown])).toThrow()
  })
  it('rejects NUL bytes, oversized args and malformed environment', () => {
    for (const patch of [{ shell: '/bin/sh\0' }, { cwd: 12 }, { args: [null] }, { args: Array(65).fill('x') }, { env: { 'BAD=KEY': 'x' } }, { env: { OK: 1 } }, { env: { OK: '\0' } }, { cols: 80 }]) expect(() => validateSpawn({ id: 'agent', ...patch })).toThrow()
  })
})
