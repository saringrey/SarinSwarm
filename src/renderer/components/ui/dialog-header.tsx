import type { ReactNode } from 'react'
import { Heading, HStack, StackItem, Text, VStack } from '@astryxdesign/core'
import IconButton from './animated-icon-button'
import { Icons } from '../../lib/icons'
const { X } = Icons

/** The one header every workspace dialog wears: valley strip, serif title, actions, close on the right. */
export default function DialogHeader({ title, subtitle, closeLabel, onClose, children }: {
  title: ReactNode
  subtitle?: ReactNode
  closeLabel: string
  onClose: () => void
  /** Extra actions, placed just left of the close button. */
  children?: ReactNode
}) {
  return (
    <HStack data-spring-photo="heading" data-dialog-header padding={5} gap={3} vAlign="center">
      <VStack gap={0.5} style={{ minWidth: 0 }}>
        <Heading level={2} data-dialog-title>{title}</Heading>
        {subtitle && <Text type="supporting" color="secondary">{subtitle}</Text>}
      </VStack>
      <StackItem size="fill" />
      {children}
      <IconButton label={closeLabel} icon={<X />} variant="ghost" onClick={onClose} />
    </HStack>
  )
}
