import { useEffect, useRef, type KeyboardEvent } from 'react'
import { Heading, HStack, Text, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'

export interface SwarmAction {
  label: string
  onSelect: () => void
  destructive?: boolean
}

export default function SwarmActionDialog({
  title,
  description,
  note,
  actions,
  onCancel
}: {
  title: string
  description: string
  note?: string
  actions: SwarmAction[]
  onCancel: () => void
}) {
  const cancel = useRef<HTMLButtonElement>(null)

  useEffect(() => { cancel.current?.focus() }, [])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
    }
  }

  return <div className="swarm-action-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onCancel() }}>
    <section className="swarm-action-dialog" role="alertdialog" aria-modal="true" aria-labelledby="swarm-action-title" aria-describedby="swarm-action-description" onKeyDown={onKeyDown}>
      <VStack gap={3}>
        <VStack gap={1.5}>
          <Heading id="swarm-action-title" level={3}>{title}</Heading>
          <Text id="swarm-action-description">{description}</Text>
          {note && <Text type="supporting" color="secondary">{note}</Text>}
        </VStack>
        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button ref={cancel} label="Cancel" variant="ghost" onClick={onCancel} />
          {actions.map(action => <Button
            key={action.label}
            label={action.label}
            variant={action.destructive ? 'ghost' : 'secondary'}
            data-destructive-action={action.destructive ? 'true' : undefined}
            onClick={action.onSelect}
            style={action.destructive ? { color: 'var(--color-error)', borderColor: 'color-mix(in srgb, var(--color-error) 55%, transparent)' } : undefined}
          />)}
        </HStack>
      </VStack>
    </section>
  </div>
}
