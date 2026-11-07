import type { RunIntent, RunTarget } from '../../shared/bridge'

export type MissionIntent = RunIntent
export interface ParsedMission {
  prompt: string
  intent?: MissionIntent
  targetIds: string[]
}

const directives: Record<MissionIntent,string> = {
  plan: 'Plan only: inspect the workspace and return a prioritized implementation plan. Do not modify files.',
  fix: 'Debug and fix the most relevant defect described. Reproduce it, identify its root cause, and verify the repair.',
  review: 'Review the requested scope for correctness, regressions, and missing tests. Report findings by severity; do not modify files unless explicitly asked.',
  ship: 'Implement the requested outcome end-to-end, run appropriate checks, and report what is ready to use.',
  build: 'Implement the requested feature end-to-end and verify it with focused checks.'
}

export function missionMention(name: string): string {
  return name.toLowerCase().split(' · ')[0].replace(/[^\w.-]+/g,'-').replace(/^-+|-+$/g,'')
}

export function selectMissionTargets(targets: RunTarget[], targetIds: string[]): RunTarget[] {
  return targetIds.length ? targets.filter(target => targetIds.includes(target.id)) : targets
}

export function parseMissionCommand(raw: string, targets: RunTarget[], selectedIntent?: MissionIntent): ParsedMission {
  const text = raw.trim()
  if (!text) return { prompt:'', targetIds:[] }
  const intentMatch = /^\/(plan|fix|review|ship|build)\b/i.exec(text)
  const intent = selectedIntent ?? intentMatch?.[1].toLowerCase() as MissionIntent | undefined
  let prompt = intentMatch ? text.slice(intentMatch[0].length).trim() : text
  const routingMention = /(^|[\t ])@([\w.-]+)(?=$|\s)/gm
  const mentions = [...prompt.matchAll(routingMention)].map(match => match[2])
  const targetIds: string[] = []
  for (const mention of mentions) {
    const normalized = mention.toLowerCase()
    const matches = targets.filter(target => target.id.toLowerCase() === normalized || target.mention?.toLowerCase() === normalized || missionMention(target.name) === normalized || missionMention(target.name.replaceAll(' · ',' ')) === normalized)
    if (!matches.length) throw new Error(`No active agent matches @${mention}.`)
    for (const match of matches) if (!targetIds.includes(match.id)) targetIds.push(match.id)
  }
  prompt = prompt.replace(routingMention,'').trim()
  if (intent && prompt) prompt = `${directives[intent]}\n\n${prompt}`
  return { prompt, intent, targetIds }
}
