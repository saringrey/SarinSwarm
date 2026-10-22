import { describe, expect, it } from 'vitest'
import { calculateTargetFps } from '../src/renderer/lib/effects'
import { readAudioBands } from '../src/renderer/lib/audio'

describe('effects load governor', () => {
  it('caps at 60 fps for 1 panel and drops to 20 fps or lower for 16 panels', () => {
    expect(calculateTargetFps(1)).toBe(60)
    expect(calculateTargetFps(16)).toBeLessThanOrEqual(20)
    expect(calculateTargetFps(24)).toBeLessThanOrEqual(20)
  })

  it('smoothly scales fps down as panel count increases', () => {
    const fps1 = calculateTargetFps(1)
    const fps4 = calculateTargetFps(4)
    const fps8 = calculateTargetFps(8)
    const fps16 = calculateTargetFps(16)
    expect(fps1).toBeGreaterThanOrEqual(fps4)
    expect(fps4).toBeGreaterThanOrEqual(fps8)
    expect(fps8).toBeGreaterThanOrEqual(fps16)
  })
})

describe('audio band reduction', () => {
  it('returns zeros when no analyser node is present', () => {
    const bands = readAudioBands(null)
    expect(bands).toEqual({
      low: 0,
      mid: 0,
      high: 0,
      rms: 0,
      onset: 0,
    })
  })

  it('correctly maps mock frequency data to normalized bands', () => {
    const mockData = new Uint8Array(1024)
    for (let i = 1; i < 20; i++) mockData[i] = 200

    const mockAnalyser = {
      frequencyBinCount: 1024,
      context: { sampleRate: 48000 },
      getByteFrequencyData: (arr: Uint8Array) => {
        arr.set(mockData)
      },
    } as unknown as AnalyserNode

    const bands = readAudioBands(mockAnalyser)
    expect(bands.low).toBeGreaterThan(0.5)
    expect(bands.rms).toBeGreaterThan(0)
    expect(bands.high).toBeLessThan(0.1)
  })
})
