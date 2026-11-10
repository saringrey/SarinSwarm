import { useCallback, useEffect, useState } from 'react'
import { HStack, List, ListItem, StackItem, Switch, Text, TextInput, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import { Icons } from '../lib/icons'
import type { SkillRecord } from '../../shared/bridge'
import { setAutomation, useAutomation } from '../lib/automation'
import { useWorkspace } from '../lib/workspace'
import { InlineMessage } from './ui/feedback'
const { ChevronUp, ChevronDown } = Icons

const LIMIT = 8

export function useSkills() {
  const { directory } = useWorkspace()
  const [skills, setSkills] = useState<SkillRecord[]>([]), [error, setError] = useState('')
  const refresh = useCallback(async () => {
    setError('')
    try { setSkills(await window.swarm?.skills.list(directory) ?? []) } catch (failure) { setError(String(failure)) }
  }, [directory])
  useEffect(() => { void refresh() }, [refresh])
  const add = useCallback(async () => {
    try { await window.swarm?.skills.add(); await refresh() } catch (failure) { setError(String(failure)) }
  }, [refresh])
  return { skills, error, refresh, add }
}

/** Switches for every skill, grouped so the built-in swarm skills come first. */
export function SkillRows({ skills, query = '' }: { skills: SkillRecord[]; query?: string }) {
  const prefs = useAutomation()
  const shown = skills.filter(item => `${item.name} ${item.description}`.toLowerCase().includes(query.toLowerCase()))
  const toggle = (id: string, enabled: boolean) => setAutomation({ skillIds: enabled ? [...prefs.skillIds, id] : prefs.skillIds.filter(item => item !== id) })
  return <List hasDividers density="compact">{shown.map(item => <ListItem
    key={item.id}
    label={item.name}
    description={item.description || item.source}
    endContent={<HStack gap={2} vAlign="center"><Text type="supporting" color="secondary">{item.source}</Text><Switch label={`Use ${item.name}`} value={prefs.skillIds.includes(item.id)} isDisabled={!prefs.skillIds.includes(item.id) && prefs.skillIds.length >= LIMIT} onChange={enabled => toggle(item.id, enabled)} /></HStack>}
  />)}</List>
}

/** The small "Skills" bar under the task box; the arrow opens the skills available to this run. */
export default function SkillsBar() {
  const prefs = useAutomation()
  const { skills, error, add } = useSkills()
  const [open, setOpen] = useState(false), [query, setQuery] = useState('')
  const chosen = skills.filter(item => prefs.skillIds.includes(item.id))
  const autoswarm = skills.find(item => item.id === 'builtin-autoswarm')
  return <VStack data-skills-bar gap={2}>
    <HStack data-skills-toggle role="button" tabIndex={0} aria-expanded={open} aria-controls="skills-panel" aria-label="Skills" vAlign="center" gap={2}
      onClick={() => setOpen(value => !value)}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpen(value => !value) } }}>
      <Text type="label">SKILLS</Text>
      <Text type="supporting" color="secondary" maxLines={1} style={{ minWidth: 0 }}>{chosen.length ? chosen.map(item => item.name).join(' · ') : 'None selected'}</Text>
      <StackItem size="fill" />
      {autoswarm && !prefs.skillIds.includes(autoswarm.id) && <Button label="Use autoswarm" size="sm" variant="ghost" onClick={event => { event.stopPropagation(); setAutomation({ skillIds: [...prefs.skillIds, autoswarm.id] }) }} />}
      {open ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
    </HStack>
    {open && <VStack id="skills-panel" data-skills-panel gap={2}>
      <HStack gap={2} vAlign="center"><StackItem size="fill"><TextInput label="Find a skill" isLabelHidden size="sm" value={query} placeholder="Find a skill…" hasClear onChange={setQuery} /></StackItem><Button label="Add skill folder" size="sm" variant="ghost" onClick={() => void add()} /></HStack>
      {error && <InlineMessage>{error}</InlineMessage>}
      <VStack style={{ maxHeight: 240, overflowY: 'auto' }}><SkillRows skills={skills} query={query} /></VStack>
      <Text type="supporting" color="secondary">Up to {LIMIT} skills are given to the orchestrator for the next task.</Text>
    </VStack>}
  </VStack>
}

export const skillSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** The "/" menu under the task box: lists matching skills while a /word is being typed at the caret. */
export function SlashSkills({ skills, query, active, onActive, onPick }: { skills: SkillRecord[]; query: string; active: number; onActive(index: number): void; onPick(skill: SkillRecord): void }) {
  const prefs = useAutomation()
  const shown = slashMatches(skills, query)
  if (!shown.length) return <VStack data-slash-menu role="listbox" aria-label="Skills" padding={2}><Text type="supporting" color="secondary">No skill matches /{query}</Text></VStack>
  return <VStack data-slash-menu role="listbox" aria-label="Skills" gap={0}>
    {shown.map((item, index) => <HStack key={item.id} data-slash-item role="option" aria-selected={index === active} data-active={index === active} gap={3} vAlign="center"
      onPointerEnter={() => onActive(index)} onPointerDown={event => { event.preventDefault(); onPick(item) }}>
      <Text data-slash-name>/{skillSlug(item.name)}</Text>
      <Text type="supporting" color="secondary" maxLines={1} style={{ minWidth: 0, flex: 1 }}>{item.description || item.source}</Text>
      {prefs.skillIds.includes(item.id) && <Text type="supporting" color="secondary">on</Text>}
    </HStack>)}
  </VStack>
}
export function slashMatches(skills: SkillRecord[], query: string): SkillRecord[] {
  const q = query.toLowerCase()
  return skills.filter(item => skillSlug(item.name).includes(q) || item.description?.toLowerCase().includes(q)).slice(0, 8)
}
export function toggleSkill(id: string, ids: string[]): string[] {
  return ids.includes(id) ? ids.filter(item => item !== id) : ids.length >= LIMIT ? ids : [...ids, id]
}
