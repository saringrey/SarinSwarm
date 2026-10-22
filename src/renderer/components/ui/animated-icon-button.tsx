import { IconButton } from '@astryxdesign/core'
import type { ComponentProps } from 'react'

/** Shared icon control with a quiet machined rim and native button semantics. */
export default function AnimatedIconButton(props: ComponentProps<typeof IconButton>) {
  return <IconButton {...props} tooltip={props.tooltip ?? props.label} data-metal-icon-button data-swarm-icon />
}
