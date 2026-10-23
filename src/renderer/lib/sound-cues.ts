import { useEffect, useRef } from 'react'
import { agentStatus, type AgentSession } from './sessions'
import type { SwarmRun } from '../../shared/bridge'

/** Which cue a status change earns, if any. */
export function cueFor(status: string): 'done' | 'attention' | 'failed' | null {
  if (status === 'Finished') return 'done'
  if (status === 'Needs approval' || status === 'Needs review') return 'attention'
  if (status === 'Failed' || status === 'Blocked') return 'failed'
  return null
}

/** Note pairs (Hz) for each cue: rising for done, a question for attention, falling for failure. */
const NOTES = { done: [659.25, 987.77], attention: [880, 880], failed: [392, 261.63] } as const

let context: AudioContext | null = null
export function playCue(cue: keyof typeof NOTES): void {
  context ??= new AudioContext()
  const start = context.currentTime
  NOTES[cue].forEach((frequency, index) => {
    const oscillator = context!.createOscillator(), gain = context!.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = frequency
    const at = start + index * 0.14
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(0.08, at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.45)
    oscillator.connect(gain).connect(context!.destination)
    oscillator.start(at); oscillator.stop(at + 0.5)
  })
}

/** A soft chime when an agent finishes, needs you, or fails. Silent on first sight of an agent. */
export function useSoundCues(agents: AgentSession[], run: SwarmRun | null, enabled: boolean): void {
  const previous = useRef(new Map<string, string>())
  useEffect(() => {
    const next = new Map(agents.map(agent => [agent.id, agentStatus(agent, run).label]))
    if (enabled) {
      const cues = new Set<keyof typeof NOTES>()
      for (const [id, status] of next) {
        const before = previous.current.get(id), cue = cueFor(status)
        if (before !== undefined && before !== status && cue) cues.add(cue)
      }
      // One chime per kind per update, so a whole swarm finishing does not clang.
      for (const cue of cues) playCue(cue)
    }
    previous.current = next
  }, [agents, run, enabled])
}
