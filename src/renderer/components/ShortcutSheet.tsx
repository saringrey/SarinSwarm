import { Dialog, HStack, VStack, Heading, Text, IconButton } from '@astryxdesign/core'
import { Icons } from '../lib/icons'
const {X} = Icons

/**
 * Every shortcut the cockpit answers, in one table. `App` binds these and this
 * sheet reads the same list, so a shortcut cannot exist without being
 * documented — which is the whole reason shortcuts are usable at all.
 *
 * The primary key is rendered as ⌘ because this is a desktop app that only ever
 * ships on the platforms where that is the right glyph; the handler itself
 * accepts Ctrl too, so a Windows or Linux build of the same code still works.
 */
export interface Shortcut { keys: string[]; what: string }

export const shortcuts: { group: string; items: Shortcut[] }[] = [
  {
    group: 'Cockpit',
    items: [
      { keys: ['⌘', ','], what: 'Open settings' },
      { keys: ['⌘', '⇧', 'P'], what: 'Search workspace commands' },
      { keys: ['⌘', 'K'], what: 'Focus the global Mission Bar' },
      { keys: ['⌘', '⇧', 'K'], what: 'Open the macOS app launcher' },
      { keys: ['⌘', 'B'], what: 'Show or hide the agent rail' },
      { keys: ['⌘', '⇧', 'F'], what: 'Enter or leave focus mode' },
      { keys: ['⌘', '/'], what: 'Show these shortcuts' },
      { keys: ['Esc'], what: 'Close the topmost dialog' }
    ]
  },
  {
    group: 'Workspace',
    items: [
      { keys: ['⌘', 'Enter'], what: 'Send the broadcast prompt' },
      { keys: ['⌘', ']'], what: 'Add an agent beside the active pane' },
      { keys: ['⌘', '\\'], what: 'Focus or unfocus the active pane' }
    ]
  }
]

/** One cap per key, so `⌘ ↵` reads as two keys and `Esc` never reads as three. */
function Caps({ keys }: { keys: string[] }) {
  return <HStack gap={1} style={{ flexShrink: 0 }}>{keys.map(key =>
    <kbd key={key} className="key-cap">{key}</kbd>)}</HStack>
}

export default function ShortcutSheet({ onClose }: { onClose: () => void }) {
  return <Dialog data-spring-dialog isOpen onOpenChange={open => { if (!open) onClose() }} purpose="info" width={520} maxHeight="80dvh" aria-label="Keyboard shortcuts">
    <VStack padding={5} gap={4}>
      <HStack hAlign="between">
        <Heading level={2}>Keyboard shortcuts</Heading>
        <IconButton label="Close shortcuts" tooltip="Close" icon={<X />} variant="ghost" onClick={onClose} />
      </HStack>
      {shortcuts.map(section => <VStack key={section.group} gap={2}>
        <Text type="label" color="secondary">{section.group.toUpperCase()}</Text>
        {section.items.map(item => <HStack key={item.what} hAlign="between" gap={4} paddingBlock={2} style={{ borderTop: 'var(--border-width) solid var(--color-border)' }}>
          <Text>{item.what}</Text>
          <Caps keys={item.keys} />
        </HStack>)}
      </VStack>)}
      <Text type="supporting" color="secondary">Windows/Linux: Ctrl replaces ⌘.</Text>
    </VStack>
  </Dialog>
}
