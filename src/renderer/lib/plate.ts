/**
 * A caustics plate, generated rather than downloaded.
 *
 * This is a local-first cockpit and the welcome step is the screen you meet
 * first, so it must not wait on a network round trip — and the refraction needs
 * high-frequency detail to be legible, which rings, spokes and glints give it
 * for free. Deterministic from a seed, so it is identical on every mount.
 */

const TAU = Math.PI * 2

function channels(hex: string, alpha: number): string {
  const match = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (!match) return `rgb(56 189 248 / ${alpha})`
  const digits = match[1]!.length === 3 ? match[1]!.split('').map(digit => digit + digit).join('') : match[1]!
  return `rgb(${parseInt(digits.slice(0, 2), 16)} ${parseInt(digits.slice(2, 4), 16)} ${parseInt(digits.slice(4, 6), 16)} / ${alpha})`
}

export function causticsPlate(accent: string, partner: string, seed = 0x9e3779b1): string {
  const size = 512
  const node = document.createElement('canvas')
  node.width = size
  node.height = size
  const context = node.getContext('2d')
  if (!context) return ''
  const cx = size * 0.42
  const cy = size * 0.37

  const wash = context.createRadialGradient(cx, cy, size * 0.03, cx, cy, size * 0.84)
  wash.addColorStop(0, channels(accent, 1))
  wash.addColorStop(0.38, channels(accent, 0.72))
  wash.addColorStop(0.72, '#0a2b42')
  wash.addColorStop(1, '#04101b')
  context.fillStyle = wash
  context.fillRect(0, 0, size, size)

  context.lineWidth = 1
  for (let ring = 0; ring < 30; ring++) {
    const t = ring / 30
    context.beginPath()
    context.arc(cx, cy, size * (0.04 + t * 0.74), 0, TAU)
    context.lineWidth = 0.8 + (ring % 4) * 0.7
    context.strokeStyle = ring % 3 === 0 ? channels(partner, 0.5) : `rgb(255 255 255 / ${0.3 - t * 0.16})`
    context.stroke()
  }

  for (let spoke = 0; spoke < 48; spoke++) {
    const angle = (spoke / 48) * TAU + 0.13
    context.beginPath()
    context.moveTo(cx + Math.cos(angle) * size * 0.05, cy + Math.sin(angle) * size * 0.05)
    context.lineTo(cx + Math.cos(angle) * size * 0.82, cy + Math.sin(angle) * size * 0.82)
    context.strokeStyle = `rgb(255 255 255 / ${spoke % 2 ? 0.07 : 0.03})`
    context.stroke()
  }

  let state = seed >>> 0
  for (let glint = 0; glint < 220; glint++) {
    state = (state * 1664525 + 1013904223) >>> 0
    const x = (state >>> 8) % size
    state = (state * 1664525 + 1013904223) >>> 0
    const y = (state >>> 8) % size
    state = (state * 1664525 + 1013904223) >>> 0
    context.beginPath()
    context.arc(x, y, 0.6 + ((state >>> 16) % 22) / 14, 0, TAU)
    context.fillStyle = `rgb(255 255 255 / ${0.14 + ((state >>> 8) % 20) / 100})`
    context.fill()
  }
  return node.toDataURL('image/jpeg', 0.86)
}