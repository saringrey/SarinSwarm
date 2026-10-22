import { describe, expect, it } from 'vitest'
import { readableInk } from '../src/renderer/lib/theme'

const luminance = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0)
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)]; return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }

describe('label ink on an accent', () => {
  it('always picks the more readable of light and dark ink', () => {
    for (const accent of ['#74aad6', '#d9695f', '#d9a748', '#4f9567', '#d7dee2', '#e8ecee', '#35aaff', '#1a1a2e', '#ff00ff', '#808080']) {
      const ink = readableInk(accent), other = ink === '#0a0d0f' ? '#f2f5f6' : '#0a0d0f'
      expect(contrast(ink, accent)).toBeGreaterThanOrEqual(contrast(other, accent))
    }
  })
})
