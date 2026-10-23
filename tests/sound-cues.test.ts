import { describe, expect, it } from 'vitest'
import { cueFor } from '../src/renderer/lib/sound-cues'

describe('sound cues', () => {
  it('chimes only for outcomes that matter to you', () => {
    expect(cueFor('Finished')).toBe('done')
    expect(cueFor('Needs approval')).toBe('attention')
    expect(cueFor('Needs review')).toBe('attention')
    expect(cueFor('Failed')).toBe('failed')
    expect(cueFor('Blocked')).toBe('failed')
    for (const quiet of ['Working', 'Ready', 'Quiet', 'Queued', 'Starting']) expect(cueFor(quiet)).toBeNull()
  })
})
