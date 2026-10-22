import { useState } from 'react'
import { HStack, Text, TextInput, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import IconButton from './ui/animated-icon-button'
import { Icons } from '../lib/icons'
import type { SwarmTemplate } from '../lib/templates'
const { Bookmark, X } = Icons

/** Saved setups as one-click chips, plus a compact "save this setup" row. */
export default function SplashTemplates({ templates, onApply, onDelete, onSave }: {
  templates: SwarmTemplate[]
  onApply: (template: SwarmTemplate) => void
  onDelete: (name: string) => void
  onSave: (name: string) => void
}) {
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const save = () => { if (!name.trim()) return; onSave(name); setName(''); setSaving(false) }
  return (
    <VStack data-splash-templates gap={1.5}>
      <HStack gap={2} vAlign="center">
        <Text data-splash-label>TEMPLATES</Text>
        <HStack data-splash-chips gap={1} wrap="wrap" style={{ flex: 1, minWidth: 0 }}>
          {templates.map(template => (
            <HStack key={template.name} data-template-chip gap={0} vAlign="center">
              <Button label={template.name} icon={<Bookmark />} size="sm" variant="ghost" aria-label={`Use template ${template.name}`} onClick={() => onApply(template)} />
              <IconButton label={`Delete template ${template.name}`} icon={<X />} size="sm" variant="ghost" onClick={() => { if (window.confirm(`Delete the template “${template.name}”?`)) onDelete(template.name) }} />
            </HStack>
          ))}
          {!templates.length && !saving && <Text type="supporting" color="secondary">None yet</Text>}
        </HStack>
        {!saving && <Button label="Save setup" size="sm" variant="ghost" onClick={() => setSaving(true)} />}
      </HStack>
      {saving && <HStack gap={1.5} vAlign="center">
        <TextInput label="Template name" isLabelHidden size="sm" value={name} placeholder="Template name" onChange={value => setName(value.slice(0, 40))} onEnter={save} width="100%" />
        <Button label="Save" size="sm" variant="secondary" isDisabled={!name.trim()} onClick={save} />
        <Button label="Cancel" size="sm" variant="ghost" onClick={() => { setSaving(false); setName('') }} />
      </HStack>}
    </VStack>
  )
}
