import { useState } from 'react'
import { HStack, Text, TextArea, VStack } from '@astryxdesign/core'
import Button from './ui/code-button'
import { defaultShaderSource, shaderSourceLimit } from '../lib/live-shaders'
import SplashShader, { validateCustomShader } from './SplashShader'

export default function ShaderEditor({ source, onApply }: { source: string; onApply(source: string): void }) {
  const [draft, setDraft] = useState(source)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(source)

  function checkDraft(): boolean {
    const problem = validateCustomShader(draft)
    setError(problem ?? '')
    return !problem
  }

  return <VStack data-shader-editor gap={2}>
    <Text type="supporting" color="secondary">Return an RGB color from shade(). UV and pointer are normalized, time is in seconds, and audio is the active visualizer level from 0 to 1.</Text>
    <div data-shader-preview role="img" aria-label="Live shader preview"><SplashShader variant="preview" previewSource={preview} /></div>
    <TextArea label="GLSL shader source" rows={10} value={draft} onChange={value => { setDraft(value.slice(0, shaderSourceLimit)); setError('') }} />
    {error && <pre role="alert">{error}</pre>}
    <HStack gap={2} wrap="wrap">
      <Button label="Apply shader" variant="primary" onClick={() => { if (checkDraft()) onApply(draft) }} isDisabled={!draft.trim() || draft === source} />
      <Button label="Preview draft" variant="secondary" onClick={() => { if (checkDraft()) setPreview(draft) }} isDisabled={!draft.trim() || draft === preview} />
      <Button label="Revert draft" variant="ghost" onClick={() => { setDraft(source); setPreview(source); setError('') }} isDisabled={draft === source && preview === source} />
      <Button label="Load example" variant="ghost" onClick={() => { setDraft(defaultShaderSource); setError('') }} />
    </HStack>
  </VStack>
}
