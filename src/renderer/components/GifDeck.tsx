import { useEffect, useRef, useState } from 'react'
import { Icons } from '../lib/icons'
const {ChevronLeft, ChevronRight, ChevronDown, ImageIcon, Pencil, Plus, Trash2, Upload, Play, Pause} = Icons
import { HStack, VStack, StackItem, Text, TextInput } from '@astryxdesign/core'
import Button from './ui/code-button'
import IconButton from './ui/animated-icon-button'
import type { MediaAsset } from '../../shared/bridge'
import { mediaClient } from '../lib/media'
import { useWorkspace } from '../lib/workspace'
import { isMotionReduced } from '../lib/effects'

export default function GifDeck({ onCollapse }: { onCollapse: () => void }) {
  const [assets, setAssets] = useState<MediaAsset[]>([])
  const [index, setIndex] = useState(0)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)

  const picker = useRef<HTMLInputElement>(null)
  const stillCanvas = useRef<HTMLCanvasElement>(null)
  const dragCounter = useRef(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const { notify } = useWorkspace()

  const asset = assets.length ? assets[Math.min(index, assets.length - 1)] : undefined
  const motionReduced = isMotionReduced()

  useEffect(() => {
    let mounted = true
    void mediaClient
      .list()
      .then(items => {
        if (mounted) setAssets(items)
      })
      .catch(error => notify(String(error)))
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    if (!asset || isPlaying || !stillCanvas.current) return
    const canvas = stillCanvas.current
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = asset.url
    img.onload = () => {
      canvas.width = img.naturalWidth || 300
      canvas.height = img.naturalHeight || 200
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0)
    }
  }, [asset, isPlaying])

  async function upload(files: FileList | null): Promise<void> {
    if (!files || busy) return
    setBusy(true)
    let added = 0
    for (const file of Array.from(files)) {
      try {
        const item = await mediaClient.add(file)
        setAssets(previous => [...previous, item])
        added++
      } catch (error) {
        notify(String(error))
      }
    }
    if (added) {
      setIndex(assets.length)
      notify(`Cached ${added} image${added === 1 ? '' : 's'}.`)
    }
    setBusy(false)
  }

  async function rename(): Promise<void> {
    if (!asset) return
    const name = draft.trim()
    try {
      await mediaClient.rename(asset.id, name)
      setAssets(previous => previous.map(item => (item.id === asset.id ? { ...item, name } : item)))
      setEditing(false)
    } catch (error) {
      notify(String(error))
    }
  }

  async function remove(): Promise<void> {
    if (!asset) return
    try {
      await mediaClient.remove(asset.id)
      const nextAssets = assets.filter(item => item.id !== asset.id)
      setAssets(nextAssets)
      setIndex(prev => Math.min(prev, Math.max(0, nextAssets.length - 1)))
      setEditing(false)
    } catch (error) {
      notify(String(error))
    }
  }

  function handleKeyDown(event: React.KeyboardEvent): void {
    if (editing || assets.length < 2) return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setIndex((index + assets.length - 1) % assets.length)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      setIndex((index + 1) % assets.length)
    }
  }

  const shouldAnimate = isPlaying && !motionReduced

  return (
    <VStack
      as="section"
      gap={2}
      padding={3}
      style={{ height: '100%', overflow: 'hidden' }}
      aria-label="Media deck"
      className={`widget gif-panel${dragging ? ' dragging' : ''}`}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onDragEnter={event => {
        event.preventDefault()
        dragCounter.current++
        if (dragCounter.current === 1) setDragging(true)
      }}
      onDragOver={event => {
        event.preventDefault()
      }}
      onDragLeave={event => {
        event.preventDefault()
        dragCounter.current--
        if (dragCounter.current <= 0) {
          dragCounter.current = 0
          setDragging(false)
        }
      }}
      onDrop={event => {
        event.preventDefault()
        dragCounter.current = 0
        setDragging(false)
        void upload(event.dataTransfer.files)
      }}
    >
      <HStack gap={2} vAlign="center" style={{ flexShrink: 0 }}>
        <ImageIcon size={16} />
        <Text weight="medium">Media deck</Text>
        <StackItem size="fill" />
        <IconButton
          label="Upload local images"
          size="sm"
          variant="ghost"
          icon={<Plus />}
          isDisabled={busy}
          onClick={() => picker.current?.click()}
        />
        <IconButton
          label="Collapse Media deck"
          size="sm"
          variant="ghost"
          icon={<ChevronDown />}
          onClick={onCollapse}
        />
      </HStack>

      <VStack
        ref={stageRef}
        className="media-stage"
        hAlign="center"
        vAlign="center"
        style={{ flex: 1, minHeight: 'var(--spacing-10)', position: 'relative' }}
      >
        {asset ? (
          shouldAnimate ? (
            <img src={asset.url} alt={asset.name} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          ) : (
            <canvas
              ref={stillCanvas}
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
            />
          )
        ) : (
          <VStack gap={1} padding={2} hAlign="center">
            <Text type="supporting" color="secondary" style={{ textAlign: 'center' }}>Drop images or use +.</Text>
          </VStack>
        )}

        {asset && asset.url.toLowerCase().endsWith('.gif') && (
          <div style={{ position: 'absolute', bottom: 6, right: 6, zIndex: 10 }}>
            <IconButton
              size="sm"
              variant="secondary"
              label={shouldAnimate ? 'Pause GIF' : 'Play GIF'}
              icon={shouldAnimate ? <Pause size={12} /> : <Play size={12} />}
              onClick={() => setIsPlaying(prev => !prev)}
            />
          </div>
        )}

        {dragging && (
          <VStack className="drop-target" hAlign="center" vAlign="center">
            <Upload size={18} />
            <Text>Release to add</Text>
          </VStack>
        )}
      </VStack>

      <HStack gap={1} style={{ flexShrink: 0 }}>
        {editing ? (
          <HStack
            as="form"
            gap={1}
            onSubmit={event => {
              event.preventDefault()
              void rename()
            }}
          >
            <TextInput
              label="Image label"
              isLabelHidden
              size="sm"
              hasAutoFocus
              value={draft}
              onChange={value => setDraft(value.slice(0, 120))}
              width="100%"
            />
            <Button label="Save" size="sm" type="submit" />
          </HStack>
        ) : (
          <>
            <Text type="supporting" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {asset?.name ?? 'Empty shelf'}
            </Text>
            {asset && (
              <IconButton
                label="Edit image label"
                size="sm"
                variant="ghost"
                icon={<Pencil />}
                onClick={() => {
                  setDraft(asset.name)
                  setEditing(true)
                }}
              />
            )}
            {asset && (
              <IconButton
                label="Remove image"
                size="sm"
                variant="ghost"
                icon={<Trash2 />}
                onClick={() => void remove()}
              />
            )}
          </>
        )}
      </HStack>

      <HStack hAlign="between" vAlign="center" style={{ flexShrink: 0 }}>
        <IconButton
          label="Previous image"
          size="sm"
          variant="ghost"
          icon={<ChevronLeft />}
          isDisabled={assets.length < 2}
          onClick={() => setIndex((index + assets.length - 1) % assets.length)}
        />
        <Text type="supporting" color="secondary">
          {asset ? `${index + 1} / ${assets.length}` : '0 images'}
        </Text>
        <IconButton
          label="Next image"
          size="sm"
          variant="ghost"
          icon={<ChevronRight />}
          isDisabled={assets.length < 2}
          onClick={() => setIndex((index + 1) % assets.length)}
        />
      </HStack>

      <input
        ref={picker}
        hidden
        type="file"
        multiple
        accept="image/gif,image/webp,image/png"
        onChange={event => {
          void upload(event.target.files)
          event.target.value = ''
        }}
      />
    </VStack>
  )
}
