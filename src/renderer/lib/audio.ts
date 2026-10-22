export interface SpectrumFeed {
  analyser: AnalyserNode
  label: string
}

export interface AudioBands {
  low: number   // 20 - 250 Hz (0..1)
  mid: number   // 250 - 4000 Hz (0..1)
  high: number  // 4000 - 16000 Hz (0..1)
  rms: number   // Overall signal level (0..1)
  onset: number // Energy delta flux / beat transient (0..1)
}

let feed: SpectrumFeed | null = null
const listeners = new Set<() => void>()

const freqData = new Uint8Array(1024)
let cachedBands: AudioBands = { low: 0, mid: 0, high: 0, rms: 0, onset: 0 }
let previousRms = 0

export function publishSpectrum(next: SpectrumFeed | null): void {
  feed = next
  for (const listener of listeners) listener()
}

export function spectrumFeed(): SpectrumFeed | null {
  return feed
}

export function subscribeSpectrum(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function readAudioBands(analyserOverride?: AnalyserNode | null): AudioBands {
  const activeAnalyser = analyserOverride ?? feed?.analyser
  if (!activeAnalyser) {
    cachedBands = { low: 0, mid: 0, high: 0, rms: 0, onset: 0 }
    previousRms = 0
    return cachedBands
  }

  const sampleRate = activeAnalyser.context?.sampleRate || 48000
  const binCount = activeAnalyser.frequencyBinCount
  activeAnalyser.getByteFrequencyData(freqData)

  const nyquist = sampleRate / 2
  const binHz = nyquist / binCount

  const lowEndBin = Math.max(1, Math.min(binCount, Math.floor(250 / binHz)))
  const midEndBin = Math.max(lowEndBin + 1, Math.min(binCount, Math.floor(4000 / binHz)))
  const highEndBin = Math.max(midEndBin + 1, Math.min(binCount, Math.floor(16000 / binHz)))

  let lowSum = 0
  for (let i = 1; i < lowEndBin; i++) lowSum += freqData[i]
  const low = lowEndBin > 1 ? lowSum / ((lowEndBin - 1) * 255) : 0

  let midSum = 0
  for (let i = lowEndBin; i < midEndBin; i++) midSum += freqData[i]
  const mid = midSum / ((midEndBin - lowEndBin) * 255)

  let highSum = 0
  for (let i = midEndBin; i < highEndBin; i++) highSum += freqData[i]
  const high = highSum / ((highEndBin - midEndBin) * 255)

  let sumSquares = 0
  for (let i = 1; i < highEndBin; i++) {
    const norm = freqData[i] / 255
    sumSquares += norm * norm
  }
  const rms = Math.sqrt(sumSquares / Math.max(1, highEndBin - 1))

  const flux = Math.max(0, rms - previousRms)
  const onset = Math.min(1, flux * 4.0)
  previousRms = rms

  cachedBands = {
    low: Math.min(1, low),
    mid: Math.min(1, mid),
    high: Math.min(1, high),
    rms: Math.min(1, rms),
    onset,
  }
  return cachedBands
}

export function currentAudioBands(): AudioBands {
  return cachedBands
}
