/**
 * Resize observations arrive in bursts (a dock drag emits many per second);
 * each one would reflow xterm and churn the PTY. This coalesces the burst
 * into one fit per animation frame and one PTY notification per quiet spell.
 */
export function createFitScheduler(deps: {
  visible(): boolean
  fit(): void
  notify(): void
  frame?(callback: () => void): number
  cancelFrame?(id: number): void
}): { schedule(): void; cancel(): void } {
  const frame = deps.frame ?? ((callback: () => void) => requestAnimationFrame(callback))
  const cancelFrame = deps.cancelFrame ?? ((id: number) => cancelAnimationFrame(id))
  let frameId: number | undefined
  let quietTimer: ReturnType<typeof setTimeout> | undefined
  return {
    schedule() {
      if (!deps.visible()) return
      if (frameId !== undefined) cancelFrame(frameId)
      frameId = frame(() => {
        frameId = undefined
        deps.fit()
        clearTimeout(quietTimer)
        quietTimer = setTimeout(() => { quietTimer = undefined; deps.notify() }, 100)
      })
    },
    cancel() {
      if (frameId !== undefined) { cancelFrame(frameId); frameId = undefined }
      clearTimeout(quietTimer); quietTimer = undefined
    },
  }
}
