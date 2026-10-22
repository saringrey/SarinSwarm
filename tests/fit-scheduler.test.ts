import { describe, expect, it, vi } from 'vitest'
import { createFitScheduler } from '../src/renderer/lib/fit-scheduler'

function manualFrame() {
  const frames: { cb: () => void; canceled: boolean }[] = []
  return {
    frame: (cb: () => void) => { frames.push({ cb, canceled: false }); return frames.length },
    cancelFrame: (id: number) => { frames[id - 1].canceled = true },
    flush: () => { for (const entry of frames.splice(0)) if (!entry.canceled) entry.cb() },
    pending: () => frames.filter(entry => !entry.canceled).length,
  }
}
function fixture(visible = true) {
  const frame = manualFrame()
  const events: string[] = []
  const scheduler = createFitScheduler({
    visible: () => visible,
    fit: () => events.push('fit'),
    notify: () => events.push('notify'),
    frame: frame.frame,
    cancelFrame: frame.cancelFrame,
  })
  return { scheduler, frame, events }
}

describe('terminal fit scheduler', () => {
  it('coalesces a burst of observations into one fit per frame', () => {
    const { scheduler, frame, events } = fixture()
    scheduler.schedule(); scheduler.schedule(); scheduler.schedule()
    expect(frame.pending()).toBe(1)
    frame.flush()
    expect(events).toEqual(['fit'])
  })
  it('notifies the pty once, 100ms after the last fit', () => {
    vi.useFakeTimers()
    try {
      const { scheduler, frame, events } = fixture()
      scheduler.schedule(); frame.flush()
      vi.advanceTimersByTime(50)
      scheduler.schedule(); frame.flush()
      vi.advanceTimersByTime(99)
      expect(events).toEqual(['fit', 'fit'])
      vi.advanceTimersByTime(1)
      expect(events).toEqual(['fit', 'fit', 'notify'])
      vi.advanceTimersByTime(1000)
      expect(events.filter(event => event === 'notify')).toHaveLength(1)
    } finally { vi.useRealTimers() }
  })
  it('fits before notifying so the viewport read sees fresh rows and cols', () => {
    vi.useFakeTimers()
    try {
      const { scheduler, frame, events } = fixture()
      scheduler.schedule(); frame.flush()
      vi.advanceTimersByTime(100)
      expect(events).toEqual(['fit', 'notify'])
    } finally { vi.useRealTimers() }
  })
  it('skips hidden hosts entirely', () => {
    vi.useFakeTimers()
    try {
      const { scheduler, frame, events } = fixture(false)
      scheduler.schedule(); frame.flush()
      vi.advanceTimersByTime(1000)
      expect(events).toEqual([])
    } finally { vi.useRealTimers() }
  })
  it('cancel drops a pending frame and a pending notification', () => {
    vi.useFakeTimers()
    try {
      const { scheduler, frame, events } = fixture()
      scheduler.schedule(); scheduler.schedule()
      scheduler.cancel()
      expect(frame.pending()).toBe(0)
      frame.flush()
      vi.advanceTimersByTime(1000)
      expect(events).toEqual([])
    } finally { vi.useRealTimers() }
  })
})
