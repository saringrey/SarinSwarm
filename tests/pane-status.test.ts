import { describe, expect, it } from 'vitest'
import { elapsed } from '../src/renderer/components/PaneStatusStrip'

describe('pane elapsed time', () => {
  it('reads like a stopwatch at each scale', () => {
    expect(elapsed(4_000)).toBe('4s')
    expect(elapsed(125_000)).toBe('2m 05s')
    expect(elapsed(3_725_000)).toBe('1h 02m')
    expect(elapsed(-5)).toBe('0s')
  })
})
