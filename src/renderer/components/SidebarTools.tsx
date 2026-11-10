import {useEffect,useRef,useState} from 'react'
import {Collapsible,VStack,HStack,Text,TextArea,ProgressBar,StatusDot} from '@astryxdesign/core'
import { Icons } from '../lib/icons'
const {Play,Pause,SkipBack,SkipForward,Music2} = Icons
import Button from './ui/code-button'
import IconButton from './ui/animated-icon-button'
import {readSetting,saveSetting} from '../lib/storage'
import {setPreferences,usePreferences} from '../lib/preferences'
import {useWorkspace} from '../lib/workspace'
import type {SpotifyState} from '../../shared/bridge'
import {setNowPlayingColor} from '../lib/now-playing'
import {isWindows} from '../lib/platform'
import { InlineMessage } from './ui/feedback'
const clock=(seconds:number)=>`${Math.floor(seconds/60).toString().padStart(2,'0')}:${Math.floor(seconds%60).toString().padStart(2,'0')}`
export default function SidebarTools() {
  const {directory,notify}=useWorkspace(),prefs=usePreferences()
  const notesKey=`notes.${directory || 'scratch'}`
  const [notes,setNotes]=useState(()=>{const raw=readSetting<unknown>(notesKey,'');return typeof raw==='string' ? raw.slice(0,20000):''})
  const [saved,setSaved]=useState(true)
  function write(key:string,value:unknown):boolean {try {saveSetting(key,value);return true} catch(error) {notify(`Could not save sidebar data: ${String(error)}`,'error');return false}}
  return <VStack gap={3} padding={3} data-sidebar-tools>
    {prefs.scratchpadVisible && <VStack data-notes paddingBlock={2} gap={2} style={{borderTop:'var(--border-width) solid var(--color-border)'}}>
      <Collapsible trigger={<Text weight="medium">Notes</Text>}>
        <VStack gap={2} paddingBlockStart={3}>
          <TextArea label="Project notes" isLabelHidden value={notes} rows={4} size="md" width="100%" placeholder="Notes…" onChange={value=>{const next=value.slice(0,20000);setNotes(next);setSaved(write(notesKey,next))}}/>
          <Text type="supporting" color="secondary" role="status">{saved ? 'Saved':'Not saved'}</Text>
        </VStack>
      </Collapsible>
    </VStack>}
    {prefs.spotifyVisible && !isWindows() && <SpotifyWidget/>}
  </VStack>
}
function SpotifyWidget() {
  const prefs=usePreferences(),{notify}=useWorkspace()
  const [track,setTrack]=useState<SpotifyState|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  const pending=useRef(false),alive=useRef(true),failures=useRef(0)
  async function refresh(action:'status'|'toggle'|'previous'|'next'|'open'='status'):Promise<void> {
    if(pending.current || !window.swarm) return
    pending.current=true;setBusy(true)
    try {const next=await window.swarm.spotify.control(action);failures.current=0;setNowPlayingColor(next.state==='playing' ? next.color:undefined);if(alive.current) {setTrack(next);setError('')}}
    catch(failure) {
      if(!alive.current) return
      const message=String(failure).replace(/^Error: /,'')
      // A busy Spotify can miss one poll; only a denied permission or a run of failures disconnects.
      failures.current++
      if(action!=='status' || /Allow|Install/.test(message) || failures.current>=3) {
        setError(message);failures.current=0
        try {setPreferences({spotifyConnected:false})} catch(error) {notify(String(error),'error')}
      }
    }
    finally {pending.current=false;if(alive.current) setBusy(false)}
  }
  useEffect(()=>{alive.current=true;if(!prefs.spotifyConnected) {setNowPlayingColor(undefined);return()=>{alive.current=false}};void refresh();const poll=setInterval(()=>{if(document.visibilityState==='visible') void refresh()},3000);return()=>{alive.current=false;clearInterval(poll)}},[prefs.spotifyConnected])
  return <VStack paddingBlock={2} style={{borderTop:'var(--border-width) solid var(--color-border)'}}><Collapsible defaultIsOpen={prefs.spotifyConnected} trigger={<HStack gap={2}><Music2 style={{width:'var(--spacing-4)',height:'var(--spacing-4)'}}/><Text weight="medium">Now playing</Text><StatusDot variant={track?.state==='playing' ? 'success':'neutral'} label={track?.state ?? 'Disconnected'}/></HStack>}><VStack gap={2} paddingBlockStart={2}>
    {!prefs.spotifyConnected ? <><Text type="supporting" color="secondary">Spotify desktop · Playback stays on your Mac.</Text><Button size="sm" variant="ghost" label="Connect Spotify" isDisabled={!window.swarm || busy} onClick={()=>{try {setPreferences({spotifyConnected:true})} catch(error) {notify(String(error),'error')}}}/></>:track?.state==='offline' ? <><Text type="supporting" color="secondary">Spotify is closed.</Text><Button label="Open Spotify" size="sm" variant="ghost" onClick={()=>void refresh('open')} isDisabled={busy}/></>:<>
      <Text weight="medium" style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{track?.title || 'No track playing'}</Text><Text type="supporting" color="secondary" style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{track?.artist || 'Choose music in Spotify'}</Text>
      {!!track?.duration && <><ProgressBar label="Track playback" isLabelHidden value={track.position} max={track.duration} variant="neutral"/><HStack hAlign="between"><Text type="code" color="secondary">{clock(track.position)}</Text><Text type="code" color="secondary">{clock(track.duration)}</Text></HStack></>}
      <HStack hAlign="center" gap={2}><IconButton label="Previous track" variant="ghost" size="sm" icon={<SkipBack/>} isDisabled={busy || !track?.title} onClick={()=>void refresh('previous')}/><IconButton label={track?.state==='playing' ? 'Pause Spotify':'Play Spotify'} variant="ghost" size="sm" icon={track?.state==='playing' ? <Pause/>:<Play/>} isDisabled={busy || !track?.title} onClick={()=>void refresh('toggle')}/><IconButton label="Next track" variant="ghost" size="sm" icon={<SkipForward/>} isDisabled={busy || !track?.title} onClick={()=>void refresh('next')}/></HStack>
    </>}
    {error && <InlineMessage type="supporting">{error}</InlineMessage>}
  </VStack></Collapsible></VStack>
}
