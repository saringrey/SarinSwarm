import { describe, expect, it } from 'vitest'
import { aspectClose, contentInsets, darkInsets, hasInsets, mapPointer, noInsets, transparentInsets } from '../src/shared/pointer-mapping'

/** Build a width×height RGBA image with a paint callback per pixel. */
function image(width: number, height: number, paint: (x: number, y: number) => [number, number, number, number]): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b, a] = paint(x, y)
    const offset = (y * width + x) * 4
    pixels[offset] = r; pixels[offset + 1] = g; pixels[offset + 2] = b; pixels[offset + 3] = a
  }
  return pixels
}

describe('mapPointer', () => {
  const view = { left: 100, top: 50, width: 800, height: 600 }
  it('round-trips all content corners and center across resize, insets, and negative origins', () => {
    for (const box of [view,{left:-900,top:-120,width:1000,height:600},{left:42,top:20,width:800,height:1000}]) {
      const video = {width:1600,height:1200}, insets = {left:40,top:28,right:20,bottom:12}
      const scale = Math.min(box.width/video.width,box.height/video.height)
      const origin = {x:box.left+(box.width-video.width*scale)/2+insets.left*scale,y:box.top+(box.height-video.height*scale)/2+insets.top*scale}
      for (const [x,y] of [[0,0],[1,0],[0,1],[1,1],[.5,.5]]) {
        const point = mapPointer({clientX:origin.x+x*(video.width-insets.left-insets.right)*scale,clientY:origin.y+y*(video.height-insets.top-insets.bottom)*scale},box,video,insets)!
        expect(point.x).toBeCloseTo(x,10);expect(point.y).toBeCloseTo(y,10)
      }
      expect(mapPointer({clientX:origin.x-1,clientY:origin.y},box,video,insets)!.x).toBeLessThan(0)
    }
  })
  it('maps a contain-fit frame exactly when the box matches the frame aspect', () => {
    expect(mapPointer({ clientX: 500, clientY: 350 }, view, { width: 1600, height: 1200 })).toEqual({ x: 0.5, y: 0.5 })
    expect(mapPointer({ clientX: 100, clientY: 50 }, view, { width: 1600, height: 1200 })).toEqual({ x: 0, y: 0 })
    expect(mapPointer({ clientX: 900, clientY: 650 }, view, { width: 1600, height: 1200 })).toEqual({ x: 1, y: 1 })
    expect(mapPointer({ clientX: 300, clientY: 200 }, view, { width: 1600, height: 1200 })).toEqual({ x: 0.25, y: 0.25 })
  })
  it('inverts the pillarbox when the pane is wider than the frame', () => {
    const wide = { left: 0, top: 0, width: 1000, height: 600 }
    expect(mapPointer({ clientX: 100, clientY: 0 }, wide, { width: 800, height: 600 })).toEqual({ x: 0, y: 0 })
    expect(mapPointer({ clientX: 900, clientY: 600 }, wide, { width: 800, height: 600 })).toEqual({ x: 1, y: 1 })
    expect(mapPointer({ clientX: 500, clientY: 300 }, wide, { width: 800, height: 600 })).toEqual({ x: 0.5, y: 0.5 })
    expect(mapPointer({ clientX: 50, clientY: 300 }, wide, { width: 800, height: 600 })).toEqual({ x: -0.0625, y: 0.5 })
  })
  it('inverts the letterbox when the pane is taller than the frame', () => {
    const tall = { left: 0, top: 0, width: 800, height: 1000 }
    expect(mapPointer({ clientX: 0, clientY: 200 }, tall, { width: 800, height: 600 })).toEqual({ x: 0, y: 0 })
    expect(mapPointer({ clientX: 800, clientY: 800 }, tall, { width: 800, height: 600 })).toEqual({ x: 1, y: 1 })
    expect(mapPointer({ clientX: 400, clientY: 500 }, tall, { width: 800, height: 600 })).toEqual({ x: 0.5, y: 0.5 })
  })
  it('accounts for a top inset measured in frame pixels', () => {
    const point = mapPointer({ clientX: 400, clientY: 14 }, { left: 0, top: 0, width: 800, height: 600 }, { width: 1600, height: 1200 }, { left: 0, top: 28, right: 0, bottom: 0 })
    expect(point).toEqual({ x: 0.5, y: 0 })
    expect(mapPointer({ clientX: 400, clientY: 600 }, { left: 0, top: 0, width: 800, height: 600 }, { width: 1600, height: 1200 }, { left: 0, top: 28, right: 0, bottom: 0 })).toEqual({ x: 0.5, y: 1 })
  })
  it('accounts for insets on all sides', () => {
    const insets = { left: 80, top: 80, right: 80, bottom: 80 }
    const box = { left: 0, top: 0, width: 800, height: 600 }
    expect(mapPointer({ clientX: 40, clientY: 40 }, box, { width: 1600, height: 1200 }, insets)).toEqual({ x: 0, y: 0 })
    expect(mapPointer({ clientX: 760, clientY: 560 }, box, { width: 1600, height: 1200 }, insets)).toEqual({ x: 1, y: 1 })
    expect(mapPointer({ clientX: 400, clientY: 300 }, box, { width: 1600, height: 1200 }, insets)).toEqual({ x: 0.5, y: 0.5 })
  })
  it('round-trips a pane point through the frame to window bounds', () => {
    // Pane 1000×800, frame 1600×1200 → scale 0.625, 25px letterbox top/bottom.
    const point = mapPointer({ clientX: 500, clientY: 400 }, { left: 0, top: 0, width: 1000, height: 800 }, { width: 1600, height: 1200 })
    expect(point).toEqual({ x: 0.5, y: 0.5 })
    const bounds = { originX: 100, originY: 100, width: 800, height: 600 }
    expect(bounds.originX + point!.x * bounds.width).toBe(500)
    expect(bounds.originY + point!.y * bounds.height).toBe(400)
  })
  it('returns null for unusable inputs instead of guessing', () => {
    expect(mapPointer({ clientX: 10, clientY: 10 }, { left: 0, top: 0, width: 800, height: 600 }, { width: 0, height: 0 })).toBeNull()
    expect(mapPointer({ clientX: 10, clientY: 10 }, { left: 0, top: 0, width: 0, height: 600 }, { width: 800, height: 600 })).toBeNull()
    expect(mapPointer({ clientX: Number.NaN, clientY: 10 }, { left: 0, top: 0, width: 800, height: 600 }, { width: 800, height: 600 })).toBeNull()
  })
  it('sanity-checks absurd insets instead of trusting them', () => {
    const point = mapPointer({ clientX: 400, clientY: 300 }, { left: 0, top: 0, width: 800, height: 600 }, { width: 1600, height: 1200 }, { left: 5000, top: -4, right: 5000, bottom: Number.NaN })
    expect(point).not.toBeNull()
    expect(Number.isFinite(point!.x)).toBe(true)
    expect(Number.isFinite(point!.y)).toBe(true)
  })
})

describe('transparentInsets', () => {
  it('trims fully transparent rows and columns from each edge', () => {
    const pixels = image(8, 4, (x, y) => (y === 0 || x === 7 ? [0, 0, 0, 0] : [200, 100, 50, 255]))
    expect(transparentInsets(pixels, 8, 4)).toEqual({ left: 0, top: 1, right: 1, bottom: 0 })
  })
  it('leaves opaque dark edges alone', () => {
    const pixels = image(8, 4, (_x, y) => (y === 3 ? [0, 0, 0, 255] : [200, 100, 50, 255]))
    expect(transparentInsets(pixels, 8, 4)).toEqual(noInsets)
    expect(hasInsets(transparentInsets(pixels, 8, 4))).toBe(false)
  })
  it('stops at a content row with even one opaque pixel', () => {
    const pixels = image(8, 4, (x, y) => (y === 0 && x > 0 ? [0, 0, 0, 0] : [200, 100, 50, 255]))
    expect(transparentInsets(pixels, 8, 4)).toEqual(noInsets)
  })
})

describe('darkInsets', () => {
  it('trims uniform near-black bars', () => {
    const pixels = image(8, 6, (_x, y) => (y >= 4 ? [9, 9, 9, 255] : [200, 100, 50, 255]))
    expect(darkInsets(pixels, 8, 6)).toEqual({ left: 0, top: 0, right: 0, bottom: 2 })
  })
  it('does not count pixels at the threshold as bars', () => {
    const pixels = image(8, 6, (_x, y) => (y >= 4 ? [10, 10, 10, 255] : [200, 100, 50, 255]))
    expect(darkInsets(pixels, 8, 6)).toEqual(noInsets)
  })
  it('does not trim a row containing text-like bright pixels', () => {
    const pixels = image(8, 6, (x, y) => (y === 5 && x === 3 ? [255, 255, 255, 255] : y === 5 ? [0, 0, 0, 255] : [200, 100, 50, 255]))
    expect(darkInsets(pixels, 8, 6)).toEqual(noInsets)
  })
  it('caps each side at forty percent of the axis', () => {
    const pixels = image(10, 10, () => [0, 0, 0, 255])
    expect(darkInsets(pixels, 10, 10)).toEqual({ left: 4, top: 4, right: 4, bottom: 4 })
  })
  it('ignores undersized buffers', () => {
    expect(darkInsets(new Uint8ClampedArray(8), 4, 4)).toEqual(noInsets)
  })
})

describe('contentInsets', () => {
  const video = { width: 1600, height: 1200 }
  it('rejects black trims when the frame already matches the window aspect', () => {
    expect(contentInsets(video, { width: 800, height: 600 }, noInsets, { left: 0, top: 0, right: 0, bottom: 120 })).toEqual(noInsets)
  })
  it('accepts black trims that explain the aspect mismatch against window bounds', () => {
    const tall = { width: 1600, height: 1320 }
    expect(contentInsets(tall, { width: 800, height: 600 }, noInsets, { left: 0, top: 0, right: 0, bottom: 120 })).toEqual({ left: 0, top: 0, right: 0, bottom: 120 })
  })
  it('rejects black trims that still do not match the window bounds', () => {
    const tall = { width: 1600, height: 1320 }
    expect(contentInsets(tall, { width: 900, height: 600 }, noInsets, { left: 0, top: 0, right: 0, bottom: 120 })).toEqual(noInsets)
  })
  it('accepts transparent trims even when aspects match', () => {
    expect(contentInsets(video, { width: 800, height: 600 }, { left: 0, top: 20, right: 0, bottom: 0 }, noInsets)).toEqual({ left: 0, top: 20, right: 0, bottom: 0 })
  })
  it('combines transparent and accepted black trims per side', () => {
    const tall = { width: 1600, height: 1320 }
    expect(contentInsets(tall, { width: 800, height: 600 }, { left: 0, top: 0, right: 0, bottom: 4 }, { left: 0, top: 0, right: 0, bottom: 120 })).toEqual({ left: 0, top: 0, right: 0, bottom: 120 })
  })
  it('keeps transparent trims when bounds are unknown but rejects black ones', () => {
    expect(contentInsets(video, undefined, { left: 0, top: 20, right: 0, bottom: 0 }, noInsets)).toEqual({ left: 0, top: 20, right: 0, bottom: 0 })
    expect(contentInsets(video, undefined, noInsets, { left: 0, top: 20, right: 0, bottom: 0 })).toEqual(noInsets)
  })
  it('returns noInsets when nothing was detected', () => {
    expect(contentInsets(video, { width: 800, height: 600 }, noInsets, noInsets)).toEqual(noInsets)
  })
})

describe('aspectClose', () => {
  it('compares aspects within a relative tolerance', () => {
    expect(aspectClose(4 / 3, 4 / 3 + 0.01)).toBe(true)
    expect(aspectClose(1.2121, 1.3333)).toBe(false)
    expect(aspectClose(0, 1)).toBe(false)
    expect(aspectClose(Number.NaN, 1)).toBe(false)
  })
})
