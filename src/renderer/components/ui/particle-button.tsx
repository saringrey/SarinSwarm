import type { ComponentProps } from 'react'
import { Button } from '@astryxdesign/core'

/** Retain Astryx action, loading, ref and keyboard semantics. */
export function ParticleButton({ children, variant = 'secondary', ...props }: ComponentProps<typeof Button>) {
  const kind = props.className?.split(/\s+/).includes('launcher-item') ? 'tile' : 'text'
  return <Button {...props} variant={variant} data-metal-button={kind} data-metal-variant={variant}>{children ?? props.label}</Button>
}
