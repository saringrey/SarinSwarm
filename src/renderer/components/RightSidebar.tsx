import { useEffect, useState } from 'react'
import { HStack, Text, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import { Icons } from '../lib/icons'
import UsagePanel from './UsagePanel'
import SidebarTools from './SidebarTools'
import Visualizer from './Visualizer'
import { setPreferences, usePreferences } from '../lib/preferences'
import { isRunning, useSessions } from '../lib/sessions'
import { useRun } from '../lib/automation'
import { isWindows } from '../lib/platform'
import type { Project } from '../lib/projects'
const { PanelRight, Pencil, Music2, AudioLines } = Icons

const RUN_LABELS: Record<string, string> = { planning: 'Planning', running: 'Working', reviewing: 'Reviewing', paused: 'Paused', awaiting_approval: 'Needs approval' }

/** Branch and change count for the open project, refreshed while the sidebar is showing. */
function useRepo(path: string | undefined, active: boolean) {
  const [repo, setRepo] = useState<{ branch: string; changed: number } | null>(null)
  useEffect(() => {
    setRepo(null)
    if (!path || !active || !window.swarm) return
    let alive = true
    const load = () => { if (document.visibilityState === 'visible') void window.swarm!.git.status(path).then(next => { if (alive) setRepo(next) }).catch(() => undefined) }
    load()
    const timer = setInterval(load, 8000)
    return () => { alive = false; clearInterval(timer) }
  }, [path, active])
  return repo
}

function ProjectCard({ project, active, onSetup }: { project: Project | null; active: boolean; onSetup(): void }) {
  const agents = useSessions(), run = useRun()
  const repo = useRepo(project?.path, active)
  const running = agents.filter(isRunning).length
  const task = run && RUN_LABELS[run.status]
  const rows = project ? [
    ...(repo ? [['Branch', repo.branch], ['Changes', repo.changed ? `${repo.changed} file${repo.changed === 1 ? '' : 's'}` : 'Clean']] : []),
    ['Agents', agents.length ? `${running} of ${agents.length} running` : 'None yet'],
    ...(task ? [['Task', `${task} · ${run.tasks.filter(item => item.status === 'completed').length}/${run.tasks.length}`]] : [])
  ] : []
  return <VStack as="section" data-side-card data-project-card aria-label="Current project" gap={3}>
    <Text data-stat-label>PROJECT</Text>
    {project ? <>
      <VStack gap={0.5}>
        <Text data-project-name maxLines={1}>{project.name}</Text>
        <Text data-project-where type="code" color="secondary" maxLines={1}>{project.path.replace(/^\/(?:Users|home)\/[^/]+/, '~')}</Text>
      </VStack>
      <dl data-side-rows>{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    </> : <>
      <Text type="supporting" color="secondary">No project open.</Text>
      <HStack><Button label="Open project" size="sm" variant="ghost" onClick={onSetup} /></HStack>
    </>}
  </VStack>
}

export default function RightSidebar({ open, onOpenChange, project, onSetup, showRail }: {
  open: boolean
  onOpenChange(open: boolean): void
  project: Project | null
  onSetup(): void
  showRail: boolean
}) {
  const prefs = usePreferences()
  // A widget switched on from the rail brings the sidebar with it, so the click is never a no-op.
  const widget = (patch: Parameters<typeof setPreferences>[0], on: boolean) => { setPreferences(patch); if (on) onOpenChange(true) }
  return <><VStack as="aside" data-right-sidebar data-open={open} aria-label="Project and usage" height="100%">
    {/* Stays mounted while collapsed so the spectrum keeps playing. */}
    <VStack data-right-body hidden={!open} gap={3} padding={3} style={{ display: open ? 'flex' : 'none', overflowY: 'auto', minHeight: 0 }} height="100%">
      <ProjectCard project={project} active={open} onSetup={onSetup} />
      <UsagePanel active={open} />
      <VStack data-side-card style={{ display: prefs.spectrumExpanded ? undefined : 'none' }}><Visualizer onCollapse={() => setPreferences({ spectrumExpanded: false })} /></VStack>
      {(prefs.scratchpadVisible || (prefs.spotifyVisible && !isWindows())) && <VStack data-side-card><SidebarTools /></VStack>}
    </VStack>
  </VStack>
    {showRail && <nav data-widget-rail aria-label="Sidebar">
      <button type="button" aria-label="Project and usage" title="Project and usage" aria-pressed={open} onClick={() => onOpenChange(!open)}><PanelRight aria-hidden="true" /></button>
      <span data-rail-rule aria-hidden="true" />
      <button type="button" aria-label="Notes" title="Notes" aria-pressed={prefs.scratchpadVisible} onClick={() => widget({ scratchpadVisible: !prefs.scratchpadVisible }, !prefs.scratchpadVisible)}><Pencil aria-hidden="true" /></button>
      {!isWindows() && <button type="button" aria-label="Now playing" title="Now playing" aria-pressed={prefs.spotifyVisible} onClick={() => widget({ spotifyVisible: !prefs.spotifyVisible }, !prefs.spotifyVisible)}><Music2 aria-hidden="true" /></button>}
      <button type="button" aria-label="Spectrum" title="Spectrum" aria-pressed={prefs.spectrumExpanded} onClick={() => widget({ spectrumExpanded: !prefs.spectrumExpanded }, !prefs.spectrumExpanded)}><AudioLines aria-hidden="true" /></button>
    </nav>}
  </>
}
