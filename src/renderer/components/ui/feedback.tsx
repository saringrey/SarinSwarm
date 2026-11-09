import type { CSSProperties, ReactNode } from 'react'
import { Text } from '@astryxdesign/core'
import { Icons } from '../../lib/icons'

/**
 * An inline error or success line. Errors are announced as alerts, successes as polite status; both
 * fade in instead of popping, and the error tone is tinted rather than plain red text, so it stays
 * readable on glass and over wallpapers in day and night mode.
 */
export function InlineMessage({ tone = 'error', children, type, style }: { tone?: 'error' | 'success'; children: ReactNode; type?: 'supporting'; style?: CSSProperties }) {
  const Icon = tone === 'error' ? Icons.TriangleAlert : Icons.Check
  return <Text role={tone === 'error' ? 'alert' : 'status'} type={type} data-inline-message={tone} style={style}>
    <Icon aria-hidden="true" data-inline-message-icon size={14} strokeWidth={2} />{children}
  </Text>
}

/** A shimmering placeholder shaped like the content that is loading. Motion stops under reduced motion. */
export function Skeleton({ label, lines = 3, tiles = 0, chart = false }: { label: string; lines?: number; tiles?: number; chart?: boolean }) {
  return <div data-skeleton role="status" aria-label={label} aria-busy="true">
    {tiles > 0 && <div data-skeleton-tiles>{Array.from({ length: tiles }, (_, index) => <span key={index} data-skeleton-block="tile" />)}</div>}
    {chart && <span data-skeleton-block="chart" />}
    {Array.from({ length: lines }, (_, index) => <span key={index} data-skeleton-block="line" style={{ width: `${[92, 78, 64, 84][index % 4]}%` }} />)}
  </div>
}
