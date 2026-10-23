import { describe, expect, it } from 'vitest'
import { artworkAllowed, dominantColor } from '../src/main/spotify'

describe('now-playing glow', () => {
  it('only fetches art from Spotify over https', () => {
    expect(artworkAllowed('https://i.scdn.co/image/ab67616d0000b273')).toBe(true)
    expect(artworkAllowed('http://i.scdn.co/image/x')).toBe(false)
    expect(artworkAllowed('https://evil.example/scdn.co')).toBe(false)
    expect(artworkAllowed('https://scdn.co.evil.example/x')).toBe(false)
    expect(artworkAllowed(42)).toBe(false)
  })
  it('averages mid-tones and ignores near-black and near-white', () => {
    // BGRA pixels: one pure black, one pure white, two mid red.
    const bitmap = Buffer.from([0, 0, 0, 255, 255, 255, 255, 255, 40, 40, 200, 255, 60, 60, 180, 255])
    expect(dominantColor(bitmap)).toBe('#be3232')
    expect(dominantColor(Buffer.from([0, 0, 0, 255]))).toBeUndefined()
  })
})
