import IconButton from './ui/animated-icon-button'
import { useEffect, useRef, useState } from 'react'
import type { IDockviewPanelProps } from 'dockview-react'
import { Dialog, HStack, StackItem, StatusDot, Text, TextInput, VStack, DropdownMenu } from '@astryxdesign/core'
import Button from './ui/code-button'
import PaneCustomization from './PaneCustomization'
import {usePaneAppearance,paneAccent,paneBackground,paneGlow,paneShowsThrough,type PaneAppearance} from '../lib/pane-appearance'
import PaneWallpaper from './PaneWallpaper'
import { Icons } from '../lib/icons'
const {AppWindow, RefreshCw, X, ChevronDown, ChevronUp, Scaling, Menu, PanelsTopLeft, Ellipsis, SlidersHorizontal} = Icons
import type { NativeInput, NativeWindow, NativeMenuItem } from '../../shared/bridge'
import type { AppProgram } from '../lib/projects'
import { appWindows, captureConstraints, captureRate, captureWindow, mirroredWindows, useRun } from '../lib/automation'
import { ambientResting, onAmbientChange } from '../lib/ambient'
import { workspaceChord } from '../lib/shortcuts'
import { contentInsets, darkInsets, mapPointer, noInsets, transparentInsets, type FrameInsets } from '../../shared/pointer-mapping'
import { InlineMessage } from './ui/feedback'
import { failureText, mirroredKey, type KeyState } from '../../shared/native-keys'
import { isWindows } from '../lib/platform'
export interface NativeParams { window?: NativeWindow; app?: AppProgram;appearance?:PaneAppearance }
export default function NativeAppPane(props: IDockviewPanelProps<NativeParams>) {
  const {api,params} = props
  const [choices,setChoices] = useState<NativeWindow[]>([])
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const generation = useRef(0)
  const opening = useRef(false)
  async function launch(): Promise<void> {
    if (!params.app || !globalThis.window.swarm || opening.current) return
    opening.current=true
    const current = ++generation.current
    setBusy(true);setError('');setChoices([])
    try {
      const app = await globalThis.window.swarm.apps.open(params.app.id,true)
      if (current !== generation.current) return
      const windows = await appWindows(app,() => current === generation.current)
      if (current !== generation.current) return
      const selected = windows.find(item => item.windowId === params.window?.windowId) ?? (windows.length === 1 ? windows[0]:undefined)
      if (selected) api.updateParameters({...params,window:selected})
      else if (windows.length) setChoices(windows)
      else setError('No window is open yet. Open a window in the app, then retry.')
    } catch (failure) { if (current === generation.current) setError(failureText(failure)) }
    finally { opening.current=false;if (current === generation.current) setBusy(false) }
  }
  useEffect(() => {
    return () => { generation.current++ }
  },[params.app?.id])
  useEffect(()=>{
    const start=()=>{if(!params.window) void launch()}
    globalThis.window.addEventListener('swarm:start',start)
    return()=>globalThis.window.removeEventListener('swarm:start',start)
  },[params.app,params.window])
  if (params.window) return <NativeWindowPane {...props} params={{...params,window:params.window}} />
  return <VStack as="section" height="100%" padding={4} gap={3} hAlign="center" vAlign="center" aria-label={`${params.app?.name ?? 'Native app'} launch`}>
    <AppWindow /><Text weight="medium">{params.app?.name ?? 'Choose a macOS app'}</Text>
    {busy && <Text role="status">Opening inside this pane…</Text>}
    {choices.map(window => <Button key={window.id} label={`Use ${window.title}`} variant="secondary" onClick={() => api.updateParameters({...params,window})} />)}
    {!busy && <Button label="Launch app in pane" onClick={() => void launch()} />}
    <Button label="Change program" variant="ghost" onClick={() => globalThis.window.dispatchEvent(new CustomEvent('swarm:program',{detail:api.id}))} />
    {error && <InlineMessage>{error}</InlineMessage>}
  </VStack>
}
type VideoFrameCallback = {
  requestVideoFrameCallback?: (callback: (now: number, metadata: { width: number; height: number; mediaTime: number }) => void) => number
  cancelVideoFrameCallback?: (handle: number) => void
}
/** Video intrinsics can be stale right after a window resize; wait for two consecutive rendered frames that agree. */
async function stableFrames(media: HTMLVideoElement, width: number, height: number): Promise<boolean> {
  const element = media as HTMLVideoElement & VideoFrameCallback
  const request = element.requestVideoFrameCallback?.bind(media)
  const cancel = element.cancelVideoFrameCallback?.bind(media)
  if (!request) return media.readyState >= 2 && media.videoWidth > 0 && media.videoHeight > 0
  return new Promise(resolve => {
    let done = false, matches = 0, handle: number | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (value: boolean): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (handle !== undefined) cancel?.(handle)
      resolve(value)
    }
    timer = setTimeout(() => finish(false),2000)
    const tick = (_now: number, metadata: { width: number; height: number }): void => {
      if (done) return
      matches = metadata.width === width && metadata.height === height ? matches + 1 : 0
      if (matches >= 2) { finish(true); return }
      handle = request(tick)
    }
    handle = request(tick)
  })
}
/** Downscaled RGBA snapshot of the current frame — border scanning costs nothing at this size. */
function calibrationFrame(media: HTMLVideoElement): { pixels: Uint8ClampedArray; width: number; height: number } | null {
  const scale = Math.min(1,256 / Math.max(media.videoWidth,media.videoHeight))
  const width = Math.max(2,Math.round(media.videoWidth * scale)), height = Math.max(2,Math.round(media.videoHeight * scale))
  const context = new OffscreenCanvas(width,height).getContext('2d',{ willReadFrequently: true })
  if (!context) return null
  context.drawImage(media,0,0,width,height)
  return { pixels: context.getImageData(0,0,width,height).data,width,height }
}
function NativeWindowPane({ api,containerApi,params }: IDockviewPanelProps<NativeParams & {window: NativeWindow}>) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const alive = useRef(true)
  const connection = useRef(0)
  const [connected,setConnected] = useState(false)
  const [captureState,setCaptureState] = useState('Disconnected')
  const [inputEnabled,setInputEnabled] = useState(false)
  const [inputGranted,setInputGranted] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [fitPane,setFitPane] = useState(true)
  const [resolution,setResolution] = useState('')
  const [menu,setMenu] = useState<NativeMenuItem[] | null>(null)
  const [menuQuery,setMenuQuery] = useState('')
  const [windowChoices,setWindowChoices] = useState<NativeWindow[] | null>(null)
  const [selected,setSelected]=useState(containerApi.activePanel?.id===api.id)
  const [keyboardFocused,setKeyboardFocused]=useState(false)
  // Engaged: the pointer is over the mirror, or keys went to it a moment ago.
  const [engaged,setEngaged]=useState(false)
  const [resting,setResting]=useState(ambientResting)
  const surface = useRef<HTMLDivElement>(null)
  const {appearance,patch,customizing,setCustomizing}=usePaneAppearance(api,params.appearance)
  const controlsCollapsed=appearance.collapsed
  useEffect(()=>{api.setTitle(appearance.title || params.window.appName)},[api,appearance.title,params.window.appName])
  const debugInput = useRef(globalThis.localStorage.getItem('swarm.native.debug') === '1')
  const lastTrace = useRef(0)
  const traceCount = useRef(0)
  const pressed = useRef(false)
  const pressedButton = useRef(0)
  const lastPointer = useRef({x:0.5,y:0.5,button:0,modifiers:[] as string[]})
  const insets = useRef<FrameInsets>(noInsets)
  const calibrationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const keyState = useRef<KeyState>({})
  const window = params.window
  const run = useRun()
  const target = run?.targets.find(item => item.windowId === window.windowId)
  const owner=run?.tasks.find(task=>task.ownsResources&&task.resourceKeys?.includes(`native-app:${window.pid}`))
  const assignment = owner ?? (target ? run?.tasks.find(task => task.targetId === target.id && task.status === 'running') ?? run?.tasks.filter(task => task.targetId === target.id).at(-1):undefined)
  const owned=useRef(false)
  owned.current=Boolean(owner)
  useEffect(() => {
    alive.current = true
    mirroredWindows.add(window)
    const visibility = api.onDidVisibilityChange(event => { stream.current?.getVideoTracks().forEach(track => { track.enabled = event.isVisible }); setCaptureState(event.isVisible ? 'Waiting for frames' : 'Paused while hidden') })
    void connect()
    return () => {
      alive.current = false; connection.current++; visibility.dispose()
      clearTimeout(calibrationTimer.current)
      if (pressed.current) void globalThis.window.swarm?.native.input({...lastPointer.current,windowId:window.windowId,kind:'pointer',phase:'up'}).catch(error => console.warn('native: could not release the remote pointer button', error))
      pressed.current = false
      stream.current?.getTracks().forEach(track => track.stop()); mirroredWindows.remove(window.windowId)
      // The window goes back to where it was before this pane borrowed it.
      void globalThis.window.swarm?.native.restore(window.windowId).catch(() => undefined)
    }
  },[api,window.windowId,window.pid])
  useEffect(() => {
    const selection = containerApi.onDidActivePanelChange(() => {
      setSelected(containerApi.activePanel?.id===api.id)
      if (containerApi.activePanel?.id !== api.id) release()
    })
    return () => selection.dispose()
  },[api,containerApi,connected,inputEnabled,window.windowId])
  async function connect(): Promise<void> {
    const current = ++connection.current
    insets.current = noInsets
    clearTimeout(calibrationTimer.current)
    release()
    setBusy(true); setError(''); setCaptureState('Connecting')
    setConnected(false)
    try {
      const next = await captureWindow(window.id,{width:(surface.current?.clientWidth ?? 0) * devicePixelRatio,height:(surface.current?.clientHeight ?? 0) * devicePixelRatio,frameRate:inputEnabled ? 60:30})
      if (!alive.current || current !== connection.current) { next.getTracks().forEach(track => track.stop()); return }
      stream.current?.getTracks().forEach(track => track.stop()); stream.current = next
      if (video.current) {
        video.current.srcObject = next
        // A hidden media element can stall Chromium's first frame. Keep it
        // visible while connecting, and leave a usable retry on failure.
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
          await Promise.race([video.current.play(),new Promise<never>((_,reject)=>{
            timer=setTimeout(()=>reject(new Error('The window did not start streaming. Reconnect the mirror.')),8000)
          })])
          if (!await stableFrames(video.current,video.current.videoWidth,video.current.videoHeight)) throw new Error('The capture has not delivered stable frames. Reconnect the mirror.')
        } finally {clearTimeout(timer)}
      }
      if (!alive.current || current !== connection.current) { next.getTracks().forEach(track => track.stop()); return }
      next.getVideoTracks()[0]?.addEventListener('ended',() => { if (alive.current && stream.current === next) { setConnected(false); setCaptureState('Disconnected'); setError('Window capture ended. Reconnect this window or explicitly choose another window.') } })
      const track = next.getVideoTracks()[0]
      if (track) { track.contentHint = 'detail'; track.enabled = api.isVisible }
      const permissions = await globalThis.window.swarm!.native.permissions()
      if (alive.current && current === connection.current) { setInputGranted(permissions.accessibility); setInputEnabled(permissions.accessibility); setConnected(true); setCaptureState(api.isVisible ? 'Live' : 'Paused while hidden'); scheduleCalibration(); setTimeout(() => { if (alive.current && current === connection.current) void calibrate() }, 1200) }
    } catch (failure) {
      if (!alive.current || current !== connection.current) return
      stream.current?.getTracks().forEach(track=>track.stop());stream.current=null
      if (alive.current) {setConnected(false);setCaptureState('Disconnected');setError(failureText(failure))}
    } finally { if (alive.current && current === connection.current) setBusy(false) }
  }
  useEffect(() => {
    const media = video.current as (HTMLVideoElement & VideoFrameCallback) | null
    if (!connected || !media?.requestVideoFrameCallback) return
    let lastFrame = performance.now(), lastMediaTime = -1, handle = 0, stopped = false
    const frame = (_now: number, metadata: { mediaTime: number }) => {
      if (stopped) return
      if (metadata.mediaTime !== lastMediaTime && !media.paused) {
        lastFrame = performance.now(); lastMediaTime = metadata.mediaTime
        if (api.isVisible && !document.hidden) setCaptureState('Live')
      }
      handle = media.requestVideoFrameCallback!(frame)
    }
    handle = media.requestVideoFrameCallback(frame)
    const timer = setInterval(() => {
      if (!api.isVisible || document.hidden) { lastFrame = performance.now(); setCaptureState('Paused while hidden'); return }
      // macOS sends no frames while a window's pixels are unchanged, so silence alone is not a
      // stall: an idle editor would be covered by a reconnect prompt. A stall is a paused player,
      // or a track the capturer itself has muted or ended.
      const track = stream.current?.getVideoTracks()[0]
      const silent = performance.now() - lastFrame > 5000 && (!track || track.muted || track.readyState === 'ended')
      if (media.paused || silent) setCaptureState('Stalled')
    }, 1000)
    return () => { stopped = true; clearInterval(timer); media.cancelVideoFrameCallback?.(handle) }
  }, [connected, api, window.windowId])
  useEffect(() => {
    // The rate follows how the mirror is being used; see captureRate.
    // The capture also follows the pane's size, so a pane made larger stays sharp instead of
    // upscaling the size it had when the mirror started.
    const element = surface.current
    if (!connected || !element) return
    const frameRate = captureRate({input:inputEnabled,selected,engaged,resting})
    let timer: ReturnType<typeof setTimeout> | undefined, previous = ''
    const apply = () => {
      const constraints = captureConstraints(element.clientWidth * devicePixelRatio,element.clientHeight * devicePixelRatio,frameRate)
      const key = JSON.stringify(constraints)
      if (key === previous) return
      previous = key
      stream.current?.getVideoTracks().forEach(track => { void track.applyConstraints(constraints).catch(error => console.warn('native: could not adjust mirror capture', error)) })
    }
    apply()
    const observer = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(apply,200) })
    observer.observe(element)
    return () => { clearTimeout(timer); observer.disconnect() }
  },[connected,inputEnabled,selected,engaged,resting])
  useEffect(() => onAmbientChange(() => setResting(ambientResting())),[])
  useEffect(() => {
    const element = surface.current
    if (!connected || !element) return
    let inside = false, timer: ReturnType<typeof setTimeout> | undefined
    // The rate drops a moment after the pointer leaves, so crossing a pane edge does not flap it.
    const rest = () => { clearTimeout(timer); timer = setTimeout(() => { if (!inside) setEngaged(false) },1500) }
    const enter = () => { inside = true; clearTimeout(timer); setEngaged(true) }
    const leave = () => { inside = false; rest() }
    const typed = () => { setEngaged(true); rest() }
    element.addEventListener('pointerenter',enter); element.addEventListener('pointermove',enter,{passive:true}); element.addEventListener('pointerleave',leave); element.addEventListener('keydown',typed)
    return () => { clearTimeout(timer); element.removeEventListener('pointerenter',enter); element.removeEventListener('pointermove',enter); element.removeEventListener('pointerleave',leave); element.removeEventListener('keydown',typed); setEngaged(false) }
  },[connected])
  useEffect(() => {
    // The real window is kept exactly behind this pane, at the pane's size unless the user chose
    // to keep its own. Behind Swarm it keeps drawing, and switching to the app finds its window
    // where the pane showed it.
    const element = surface.current
    const windows = isWindows()
    if (!element || !connected || !inputEnabled || owner || (windows && !fitPane)) return
    let timer: ReturnType<typeof setTimeout>,pending = false,again = false
    let previous = ''
    const place = async () => {
      if (!alive.current || owned.current || !api.isVisible || element.clientWidth < 128 || element.clientHeight < 128) return
      if (pending) {again=true;return}
      const view = globalThis.window, rect = element.getBoundingClientRect()
      // CSS pixels become screen points through the page zoom; this window has no frame of its own.
      const zoom = view.innerWidth > 0 && view.outerWidth > 0 ? view.outerWidth / view.innerWidth : 1
      const extent = {windowId:window.windowId,width:Math.min(8192,Math.round(rect.width * zoom)),height:Math.min(8192,Math.round(rect.height * zoom))}
      // Windows captures a covered window without drawing the pointer into it, so there the window only takes the pane's size.
      const size = windows ? extent : {...extent,x:Math.round(view.screenX + rect.left * zoom),y:Math.round(view.screenY + rect.top * zoom),fit:fitPane}
      const key = JSON.stringify(size)
      if (key === previous) return
      previous=key;pending=true
      try { await view.swarm!.native.resize(size); scheduleCalibration() }
      catch (failure) { if (alive.current&&!owned.current) {if (fitPane) setFitPane(false);setError(`${failureText(failure)} The live view still scales to fit.`)} }
      finally {pending=false;if(again) {again=false;void place()}}
    }
    const schedule = () => {clearTimeout(timer);timer=setTimeout(() => void place(),120)}
    const observer = new ResizeObserver(schedule);observer.observe(element)
    const visibility = api.onDidVisibilityChange(schedule);schedule()
    // Nothing announces that the Swarm window itself moved, or that a neighbouring pane pushed this one sideways.
    let corner = ''
    const follow = setInterval(() => {
      const rect = element.getBoundingClientRect(), now = `${globalThis.window.screenX}:${globalThis.window.screenY}:${Math.round(rect.left)}:${Math.round(rect.top)}`
      if (now !== corner) {corner=now;schedule()}
    },300)
    return () => {clearTimeout(timer);clearInterval(follow);observer.disconnect();visibility.dispose()}
  },[api,connected,inputEnabled,fitPane,window.windowId,owner?.id])
  useEffect(() => {
    // A problem with one click or key is news for a moment, not a fixture: while the mirror is
    // live it fades on its own. A mirror that is down keeps its reason until it is reconnected.
    if (!error || !connected) return
    const timer = setTimeout(() => setError(''),6000)
    return () => clearTimeout(timer)
  },[error,connected])
  async function enableInput(): Promise<void> {
    const permissions = await globalThis.window.swarm!.native.permissions()
    setInputGranted(permissions.accessibility); setInputEnabled(permissions.accessibility)
    if (!permissions.accessibility) { await globalThis.window.swarm!.native.settings('accessibility'); setError('Enable Swarm in Accessibility, then select Enable input again.') }
  }
  function send(request: Omit<NativeInput,'windowId'>): void {
    if (!connected || !inputEnabled || owned.current) return
    if (captureState !== 'Live' && !(request.kind === 'pointer' && request.phase === 'up')) return
    // Release a held button even if another pane became active mid-drag.
    if (containerApi.activePanel?.id !== api.id && !(request.kind === 'pointer' && request.phase === 'up')) return
    void globalThis.window.swarm!.native.input({ ...request,windowId:window.windowId }).catch(failure => { if (alive.current) setError(failureText(failure)) })
  }
  function position(event: {clientX: number; clientY: number}): {x:number;y:number} | null {
    const media = video.current
    if (!media || !media.videoWidth || !media.videoHeight) return null
    const view = media.getBoundingClientRect(), frame = {width:media.videoWidth,height:media.videoHeight}
    const point = mapPointer(event,view,frame,insets.current)
    if (debugInput.current && traceCount.current < 512 && Date.now()-lastTrace.current >= 250) {
      lastTrace.current=Date.now()
      traceCount.current++
      console.debug('native.mapping',{at:lastTrace.current,paneId:api.id,selectedPane:containerApi.activePanel?.id,windowId:window.windowId,pid:window.pid,source:{x:event.clientX,y:event.clientY},view:view.toJSON(),frame,insets:insets.current,scale:Math.min(view.width/frame.width,view.height/frame.height),normalized:point})
    }
    return point
  }
  async function calibrate(): Promise<void> {
    const media = video.current
    if (!media || !media.videoWidth || !media.videoHeight) return
    const current = connection.current
    const width = media.videoWidth, height = media.videoHeight
    if (!await stableFrames(media,width,height)) return
    if (!alive.current || current !== connection.current || !video.current || media.videoWidth !== width || media.videoHeight !== height) return
    const frame = calibrationFrame(media)
    if (!frame) return
    const transparent = transparentInsets(frame.pixels,frame.width,frame.height)
    const dark = darkInsets(frame.pixels,frame.width,frame.height)
    const sx = width / frame.width, sy = height / frame.height
    const toVideo = (value: FrameInsets): FrameInsets => ({left:value.left*sx,top:value.top*sy,right:value.right*sx,bottom:value.bottom*sy})
    let bounds: Pick<NativeWindow,'width'|'height'> | undefined = undefined
    try { bounds = (await globalThis.window.swarm?.native.windows() ?? []).find(item => item.windowId === window.windowId) } catch { bounds = undefined }
    if (!alive.current || current !== connection.current) return
    // Always run through contentInsets so the letterbox fallback can trim
    // opaque shadows/title bars even when pixel scans find no border.
    insets.current = contentInsets({width,height},bounds,toVideo(transparent),toVideo(dark))
  }
  function scheduleCalibration(): void {
    clearTimeout(calibrationTimer.current)
    calibrationTimer.current = setTimeout(() => void calibrate(),250)
  }
  function release(): void {
    if (pressed.current) send({...lastPointer.current,kind:'pointer',phase:'up'})
    pressed.current = false
  }
  function lostCapture(event: React.PointerEvent<HTMLElement>): void {
    // Native activation can drop Chromium capture while the physical button remains held.
    if (pressed.current && document.hasFocus() && document.activeElement === surface.current && containerApi.activePanel?.id === api.id) {
      try { event.currentTarget.setPointerCapture(event.pointerId); return } catch { /* Release if the pointer has already departed. */ }
    }
    release()
  }
  function pointer(event: React.PointerEvent,phase: 'down'|'up'|'move'): void {
    // Every move is sent: the main process keeps only the newest waiting move per window, so the
    // app tracks the pointer without a renderer-side throttle adding up to a frame of lag.
    if (!connected || !inputEnabled || owned.current) return
    if (phase === 'down') api.setActive()
    if (containerApi.activePanel?.id !== api.id && !pressed.current) return
    const point = position(event)
    if (!point) { if (phase === 'up') release(); return }
    if ((phase === 'down' || !pressed.current) && (point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1)) return
    const x = Math.max(0,Math.min(1,point.x)),y = Math.max(0,Math.min(1,point.y))
    event.preventDefault()
    if (phase === 'down') {
      (event.currentTarget as HTMLElement).focus()
      pressed.current = true; pressedButton.current = Math.min(2,event.button); event.currentTarget.setPointerCapture(event.pointerId)
    }
    const button = phase === 'move' && !pressed.current ? -1:pressedButton.current
    const modifiers = [event.metaKey ? 'meta':'',event.ctrlKey ? 'ctrl':'',event.altKey ? 'alt':'',event.shiftKey ? 'shift':''].filter(Boolean)
    // A drag's final position is sent as a move before its release, as a real mouse does.
    if (phase === 'up' && pressed.current && (x !== lastPointer.current.x || y !== lastPointer.current.y)) send({kind:'pointer',phase:'move',x,y,button,modifiers})
    if (phase === 'up') pressed.current = false
    lastPointer.current = {x,y,button,modifiers}
    send({kind:'pointer',phase,...lastPointer.current})
  }
  return <VStack as="section" height="100%" aria-label={`${window.appName} mirrored window`} onPointerDownCapture={() => api.setActive()} onFocusCapture={() => api.setActive()} style={{ minWidth:0,background:paneBackground(appearance) || 'var(--color-background-surface)',borderInlineStart:`var(--border-width) solid ${paneAccent(appearance)}`,boxShadow:appearance.glow ? `inset 0 0 ${appearance.glow}px color-mix(in srgb, ${paneGlow(appearance)} 24%, transparent)` : undefined }}>
    <HStack id={`${api.id}-controls`} padding={2} gap={2} data-pane-drag={api.id} style={{ display:controlsCollapsed ? 'none':'flex',flexShrink:0,borderBottom:'var(--border-width) solid var(--color-border)',cursor:'grab' }}>
      <AppWindow /><Text weight="medium">{appearance.title || window.appName}</Text><Text type="supporting" color="secondary" style={{minWidth:0,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{window.title}</Text><StackItem size="fill" /><StatusDot variant={captureState === 'Live' ? 'success':captureState === 'Stalled' ? 'warning':'neutral'} label={captureState} /><Text type="supporting" color="secondary" aria-live="polite">{captureState}</Text><IconButton label={`Close ${window.appName} mirror`} icon={<X />} variant="ghost" onClick={() => void api.close()} />
    </HStack>
    <StackItem size="fill" style={{ minHeight:0,position:'relative',overflow:'hidden' }}>
      {appearance.wallpaper !== 'none' && <PaneWallpaper wallpaper={appearance.wallpaper} strength={appearance.wallpaperStrength} />}
      <VStack ref={surface} height="100%" tabIndex={0} aria-label={`Interact with ${window.appName}`} data-pane-through={paneShowsThrough(appearance) || undefined} style={{cursor:'default',position:'relative'}} onFocus={()=>setKeyboardFocused(true)} onPointerDown={e => pointer(e,'down')} onPointerUp={e => pointer(e,'up')} onPointerMove={e => pointer(e,'move')} onPointerCancel={release} onLostPointerCapture={lostCapture} onBlur={()=>{release();setKeyboardFocused(false)}} onContextMenu={e => e.preventDefault()} onWheel={e => {
        const point = position(e)
        if (!point || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1) return
        send({kind:'scroll',...point,deltaX:Math.max(-2000,Math.min(2000,e.deltaX)),deltaY:Math.max(-2000,Math.min(2000,e.deltaY))})
      }} onPaste={e => { e.preventDefault(); send({kind:'text',text:e.clipboardData.getData('text').slice(0,8192)}) }} onKeyDown={e => {
        if (!connected || !inputEnabled || owned.current || containerApi.activePanel?.id !== api.id) return
        // Cockpit chords bubble to the window listener in App.tsx; everything
        // else belongs to the mirrored app.
        if (workspaceChord(e)) return
        // Lone modifiers stay local so menus and system chords keep working.
        const key = mirroredKey(e.nativeEvent,keyState.current)
        if (!['Meta','Control','Alt','Shift'].includes(e.key)) { e.preventDefault(); e.stopPropagation() }
        if (key) send(key)
      }}>
        <video ref={video} autoPlay muted playsInline onResize={() => { const media=video.current;if(media) setResolution(`${media.videoWidth} × ${media.videoHeight}`);scheduleCalibration() }} style={{ width:'100%',height:'100%',objectFit:'contain',visibility:connected || busy ? 'visible':'hidden' }} />
      </VStack>
      {(!connected || captureState === 'Stalled') && <VStack gap={3} padding={5} hAlign="center" vAlign="center" style={{position:'absolute',inset:0}}><AppWindow /><Text weight="medium">{captureState === 'Stalled' ? 'Capture stopped delivering frames' : `Bring ${window.appName} into your workspace`}</Text><Button label={busy ? 'Connecting…':captureState === 'Stalled' ? 'Reconnect mirror':'Start live mirror'} isDisabled={busy} onClick={() => void connect()} /><Button label="Screen Recording settings" variant="ghost" onClick={() => void globalThis.window.swarm?.native.settings('screen')} /></VStack>}
      {/* Floats over the picture: a row here would shrink the pane and resize the mirrored app with it. */}
      {error && <div data-mirror-notice style={{position:'absolute',insetInline:'var(--spacing-2)',bottom:'var(--spacing-2)',display:'flex',justifyContent:'center',pointerEvents:'none'}}><InlineMessage>{error}</InlineMessage></div>}
    </StackItem>
    {windowChoices && <Dialog isOpen onOpenChange={open => {if(!open) setWindowChoices(null)}} aria-label={`${window.appName} windows`} width="min(90vw, 600px)" maxHeight="80dvh">
      <VStack gap={3}><HStack hAlign="between"><Text weight="medium">{window.appName} · Choose window</Text><IconButton label="Close window picker" icon={<X />} variant="ghost" onClick={() => setWindowChoices(null)} /></HStack>
        <Text type="supporting" color="secondary">Switch documents or select an app dialog to control it inside this pane.</Text>
        {windowChoices.map(choice => <Button key={choice.id} label={`Use ${choice.title}`} variant="ghost" onClick={() => {release();setWindowChoices(null);api.updateParameters({...params,window:choice})}} />)}
      </VStack>
    </Dialog>}
    {menu && <Dialog isOpen onOpenChange={open => {if (!open) setMenu(null)}} aria-label={`${window.appName} app menu`} width="min(90vw, 600px)" maxHeight="80dvh">
      <VStack gap={3}><HStack hAlign="between"><Text weight="medium">{window.appName} · App menu</Text><IconButton label="Close app menu" icon={<X />} variant="ghost" onClick={() => setMenu(null)} /></HStack>
        <TextInput label="Find app command" hasAutoFocus hasClear value={menuQuery} onChange={setMenuQuery} />
        <VStack gap={1}>{menu.filter(item => item.label.toLowerCase().includes(menuQuery.toLowerCase())).map(item => <Button key={item.path.join('.')} label={item.label} isDisabled={!item.enabled} variant="ghost" onClick={() => {send({kind:'menu',path:item.path,text:item.title});setMenu(null)}} style={{justifyContent:'flex-start'}} />)}</VStack>
      </VStack>
    </Dialog>}
    {assignment && <HStack padding={2} gap={2}><StatusDot variant={assignment.status === 'failed' ? 'error':assignment.status === 'completed' ? 'success':'neutral'} label={assignment.status} /><Text type="supporting">{assignment.title}</Text><Text type="supporting" color="secondary" style={{overflow:'hidden',whiteSpace:'nowrap',textOverflow:'ellipsis'}}>{assignment.error ?? assignment.output.trim().split('\n').at(-1)}</Text></HStack>}
    <HStack padding={2} gap={2} style={{flexShrink:0}}>{controlsCollapsed && <HStack gap={1} vAlign="center"><Text type="supporting">{window.appName}</Text><StatusDot variant={captureState === 'Live' ? 'success':captureState === 'Stalled' ? 'warning':'neutral'} label={captureState} /><Text type="supporting" color="secondary">{captureState}</Text></HStack>}<Text type="supporting" color="secondary" maxLines={1}>{owner ? `Agent owns input · ${owner.status}`:!connected ? 'Not connected':inputEnabled ? 'Mouse · keyboard · paste':inputGranted ? 'Live view · input paused':'Live view · input requires Accessibility'}</Text>{connected&&!owner&&<Text type="supporting" color={selected?'primary':'secondary'}>{selected?(keyboardFocused?'Keyboard focused':'Selected target'):'Input inactive'}</Text>}<StackItem size="fill" />{connected && !inputEnabled && !owner && <Button label="Enable input" size="sm" variant="secondary" onClick={() => void enableInput().catch(failure => setError(failureText(failure)))} />}<IconButton size="sm" variant="ghost" label={`${window.appName} app menu`} tooltip="App menu · File, Edit, View and more" icon={<Menu />} isDisabled={!connected || !inputEnabled || Boolean(owner)} onClick={() => {setMenuQuery('');void globalThis.window.swarm!.native.menu(window.windowId).then(items => {if(alive.current) setMenu(items)}).catch(failure => {if(alive.current) setError(failureText(failure))})}} />{!controlsCollapsed && <Text type="supporting" color="secondary" aria-label="Capture resolution" style={{flexShrink:0}}>{resolution}</Text>}
      <DropdownMenu menuWidth={256} alignment="end" hasChevron={false} button={{label:`${window.appName} pane options`,isIconOnly:true,icon:<Ellipsis/>,variant:'ghost',size:'sm'}} items={[
        {label:'Agent customization',icon:SlidersHorizontal,onClick:()=>setCustomizing(true)},
        {label:'Change program',icon:AppWindow,onClick:()=>globalThis.window.dispatchEvent(new CustomEvent('swarm:program',{detail:api.id}))},
        {label:'Choose window',icon:PanelsTopLeft,onClick:()=>void globalThis.window.swarm!.native.windows().then(list=>{if(alive.current) setWindowChoices(list.filter(item=>item.appPath===window.appPath))}).catch(failure=>{if(alive.current) setError(failureText(failure))})},
        {type:'divider'},
        {label:'Reconnect mirror',icon:RefreshCw,isDisabled:busy,onClick:()=>void connect()},
        {label:fitPane ? 'Keep current window size':'Resize app to pane',icon:Scaling,isDisabled:Boolean(owner),onClick:()=>setFitPane(!fitPane)},
        {label:inputEnabled ? 'Pause input':'Enable input',onClick:()=>inputEnabled ? setInputEnabled(false):void enableInput()}
      ]}/>
      <IconButton size="sm" variant="ghost" label={`${window.appName} ${controlsCollapsed ? 'show':'hide'} controls`} aria-expanded={!controlsCollapsed} aria-controls={`${api.id}-controls`} tooltip={controlsCollapsed ? 'Show pane controls':'Hide pane controls'} icon={controlsCollapsed ? <ChevronUp />:<ChevronDown />} onClick={() => patch({collapsed:!controlsCollapsed})} /></HStack>
    {customizing && <PaneCustomization name={window.appName} native appearance={appearance} onChange={patch} onSave={()=>patch(appearance)} onClose={()=>setCustomizing(false)}/>}
  </VStack>
}
