import type { NativeWindow } from './bridge'

/** Border insets of the actual window content inside a captured frame, in frame pixels. */
export interface FrameInsets { left: number; top: number; right: number; bottom: number }

export const noInsets: FrameInsets = Object.freeze({ left: 0, top: 0, right: 0, bottom: 0 })

export function hasInsets(insets: FrameInsets): boolean {
  return insets.left > 0 || insets.top > 0 || insets.right > 0 || insets.bottom > 0
}

/** Relative comparison — 4/3 vs 4:3.01 must read as equal, 1.21 vs 1.33 must not. */
export function aspectClose(a: number, b: number, tolerance = 0.02): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return false
  return Math.abs(a - b) / Math.max(a, b) <= tolerance
}

type Pixels = Uint8Array | Uint8ClampedArray

function usable(pixels: Pixels, width: number, height: number): boolean {
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && pixels.length >= width * height * 4
}

const transparentAlpha = 8
const darkChannel = 10
/** A line only counts as a border when nearly every one of its pixels agrees; glyphs and rounded corners never do. */
function lineAgrees(count: number, length: number): boolean {
  return count * 100 >= length * 98
}

function transparentRow(pixels: Pixels, width: number, row: number): boolean {
  let count = 0
  for (let x = 0; x < width; x++) if (pixels[(row * width + x) * 4 + 3] < transparentAlpha) count++
  return lineAgrees(count, width)
}

function transparentCol(pixels: Pixels, width: number, height: number, col: number): boolean {
  let count = 0
  for (let y = 0; y < height; y++) if (pixels[(y * width + col) * 4 + 3] < transparentAlpha) count++
  return lineAgrees(count, height)
}

function darkOffset(pixels: Pixels, offset: number): boolean {
  return pixels[offset] < darkChannel && pixels[offset + 1] < darkChannel && pixels[offset + 2] < darkChannel
}

function darkRow(pixels: Pixels, width: number, row: number): boolean {
  let count = 0
  for (let x = 0; x < width; x++) if (darkOffset(pixels, (row * width + x) * 4)) count++
  return lineAgrees(count, width)
}

function darkCol(pixels: Pixels, width: number, height: number, col: number): boolean {
  let count = 0
  for (let y = 0; y < height; y++) if (darkOffset(pixels, (y * width + col) * 4)) count++
  return lineAgrees(count, height)
}

/** Trimming more than 40% of an axis means the frame mostly is the border; refuse instead. */
const trimCap = (axis: number): number => Math.floor(axis * 0.4)

export function transparentInsets(pixels: Pixels, width: number, height: number): FrameInsets {
  if (!usable(pixels, width, height)) return noInsets
  const maxRows = trimCap(height), maxCols = trimCap(width)
  let top = 0; while (top < maxRows && transparentRow(pixels, width, top)) top++
  let bottom = 0; while (bottom < maxRows && transparentRow(pixels, width, height - 1 - bottom)) bottom++
  let left = 0; while (left < maxCols && transparentCol(pixels, width, height, left)) left++
  let right = 0; while (right < maxCols && transparentCol(pixels, width, height, width - 1 - right)) right++
  return hasInsets({ left, top, right, bottom }) ? { left, top, right, bottom } : noInsets
}

/** Works for RGBA (canvas) and BGRA (Electron NativeImage) layouts alike — alpha is skipped. */
export function darkInsets(pixels: Pixels, width: number, height: number): FrameInsets {
  if (!usable(pixels, width, height)) return noInsets
  const maxRows = trimCap(height), maxCols = trimCap(width)
  let top = 0; while (top < maxRows && darkRow(pixels, width, top)) top++
  let bottom = 0; while (bottom < maxRows && darkRow(pixels, width, height - 1 - bottom)) bottom++
  let left = 0; while (left < maxCols && darkCol(pixels, width, height, left)) left++
  let right = 0; while (right < maxCols && darkCol(pixels, width, height, width - 1 - right)) right++
  return hasInsets({ left, top, right, bottom }) ? { left, top, right, bottom } : noInsets
}

/**
 * Picks which scanned trims to trust. Transparent borders are never content, so they always survive.
 * Black borders are ambiguous (Terminal windows are black edge-to-edge), so they are only accepted when they
 * are the missing piece of an aspect mismatch: frame minus trim must match the real window bounds.
 */
export function contentInsets(
  video: { width: number; height: number },
  bounds: Pick<NativeWindow, 'width' | 'height'> | undefined,
  transparent: FrameInsets,
  dark: FrameInsets,
): FrameInsets {
  const boundsAspect = bounds && Number.isFinite(bounds.width) && Number.isFinite(bounds.height) && bounds.width! > 0 && bounds.height! > 0 ? bounds.width! / bounds.height! : 0
  const frameAspect = Number.isFinite(video.width) && Number.isFinite(video.height) && video.width > 0 && video.height > 0 ? video.width / video.height : 0
  // Letterbox fallback: ONLY when pixel scans find nothing (opaque shadows,
  // solid title bars). When pixels report a border, trust them — symmetric
  // guessing would override asymmetric real borders (e.g. bottom-only bars).
  let letterbox: FrameInsets = noInsets
  if (!hasInsets(transparent) && !hasInsets(dark) && boundsAspect > 0 && frameAspect > 0 && !aspectClose(frameAspect, boundsAspect)) {
    if (frameAspect > boundsAspect) {
      const expected = video.height * boundsAspect
      const trim = Math.min(trimCap(video.width), Math.max(0, Math.round((video.width - expected) / 2)))
      if (trim > 2) letterbox = { left: trim, top: 0, right: video.width - expected - trim > 0 ? Math.round(video.width - expected - trim) : trim, bottom: 0 }
    } else {
      const expected = video.width / boundsAspect
      const trim = Math.min(trimCap(video.height), Math.max(0, Math.round((video.height - expected) / 2)))
      if (trim > 2) letterbox = { left: 0, top: trim, right: 0, bottom: video.height - expected - trim > 0 ? Math.round(video.height - expected - trim) : trim }
    }
  }
  if (!hasInsets(transparent) && !hasInsets(dark) && !hasInsets(letterbox)) return noInsets
  const darkAccepted = boundsAspect > 0 && frameAspect > 0 && hasInsets(dark) && !aspectClose(frameAspect, boundsAspect) &&
    aspectClose((video.width - dark.left - dark.right) / (video.height - dark.top - dark.bottom), boundsAspect)
  const merged = {
    left: Math.max(transparent.left, darkAccepted ? dark.left : 0, letterbox.left),
    top: Math.max(transparent.top, darkAccepted ? dark.top : 0, letterbox.top),
    right: Math.max(transparent.right, darkAccepted ? dark.right : 0, letterbox.right),
    bottom: Math.max(transparent.bottom, darkAccepted ? dark.bottom : 0, letterbox.bottom),
  }
  if (hasInsets(merged)) return merged
  // Pure letterbox (no pixel evidence) still beats noInsets: it centers the
  // content box so hover/click land in the true window instead of the border.
  if (hasInsets(letterbox)) return letterbox
  return noInsets
}

function cleanInset(value: number, axis: number): number {
  return Number.isFinite(value) && value > 0 ? Math.min(Math.round(value), trimCap(axis)) : 0
}

/**
 * Inverse of `object-fit: contain` (with frame insets): pane coordinates to normalized [0,1] frame content
 * coordinates. Raw and unclamped — callers decide whether out-of-frame points are discarded.
 */
export function mapPointer(
  point: { clientX: number; clientY: number },
  view: { left: number; top: number; width: number; height: number },
  video: { width: number; height: number },
  insets: FrameInsets = noInsets,
): { x: number; y: number } | null {
  if (!Number.isFinite(point.clientX) || !Number.isFinite(point.clientY)) return null
  if (![view.left, view.top, view.width, view.height, video.width, video.height].every(Number.isFinite)) return null
  if (view.width <= 0 || view.height <= 0 || video.width <= 0 || video.height <= 0) return null
  const frame = {
    left: cleanInset(insets.left, video.width),
    right: cleanInset(insets.right, video.width),
    top: cleanInset(insets.top, video.height),
    bottom: cleanInset(insets.bottom, video.height),
  }
  const scale = Math.min(view.width / video.width, view.height / video.height)
  const width = (video.width - frame.left - frame.right) * scale
  const height = (video.height - frame.top - frame.bottom) * scale
  const left = view.left + (view.width - video.width * scale) / 2 + frame.left * scale
  const top = view.top + (view.height - video.height * scale) / 2 + frame.top * scale
  const x = (point.clientX - left) / width
  const y = (point.clientY - top) / height
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
}
