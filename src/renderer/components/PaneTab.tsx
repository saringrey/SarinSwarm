import { HStack, Text } from '@astryxdesign/core'
import type { IDockviewPanelHeaderProps } from 'dockview-react'
import { Icons } from '../lib/icons'
const {AudioLines, ImageIcon, Radio, AppWindow, Workflow} = Icons

export type PanelKind = 'terminal' | 'visualizer' | 'gif' | 'broadcast' | 'native' | 'workflow'

export interface PaneTabParams {
  kind: PanelKind
  /** Agent index. Widgets have none, and show a glyph instead. */
  number?: number
}

const glyphs = { visualizer: AudioLines, gif: ImageIcon, broadcast: Radio, native: AppWindow, workflow: Workflow } as const

/** Only stacked panes show this strip; each tab names its actual pane. */
export default function PaneTab({ params,api }: IDockviewPanelHeaderProps<PaneTabParams>) {
  const Glyph = params.kind === 'terminal' ? undefined : glyphs[params.kind]
  return (
    <HStack gap={2} paddingInline={2}>
      {Glyph && <Glyph size={13} strokeWidth={2} />}<Text type="supporting">{api.title}</Text>
    </HStack>
  )
}
