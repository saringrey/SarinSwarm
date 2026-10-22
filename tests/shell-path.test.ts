import { describe, expect, it } from 'vitest'
import { mergePath, readShellPath } from '../src/main/shell-path'

describe('login shell PATH for apps opened from Finder', () => {
  it('puts the shell entries first and drops duplicates', () => {
    expect(mergePath('/usr/bin:/bin', '/opt/homebrew/bin:/usr/bin')).toBe('/opt/homebrew/bin:/usr/bin:/bin')
  })
  it('keeps the current PATH when the shell gives nothing', () => {
    expect(mergePath('/usr/bin:/bin', undefined)).toBe('/usr/bin:/bin')
  })
  it('reads PATH through the fenced marker, ignoring anything the shell prints', async () => {
    const path = await readShellPath('/bin/sh')
    expect(path).toBeTruthy()
    expect(path).not.toContain('__SWARM_PATH__')
  })
})
