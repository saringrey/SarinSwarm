import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import type {SpotifyState} from '../shared/bridge'
const execute=promisify(execFile)
const commands={status:'',toggle:'player.playpause();',next:'player.nextTrack();',previous:'player.previousTrack();',open:'player.activate();'} as const
export function spotifyState(raw:unknown):SpotifyState {
  if(!raw || typeof raw!=='object') throw new Error('Spotify returned an invalid response.')
  const value=raw as Partial<SpotifyState>
  const text=(input:unknown)=>typeof input==='string' ? input.slice(0,1000):''
  const number=(input:unknown)=>typeof input==='number' && Number.isFinite(input) ? Math.max(0,Math.min(86400,input)):0
  return {state:['playing','paused','stopped'].includes(value.state ?? '') ? value.state!:'offline',title:text(value.title),artist:text(value.artist),album:text(value.album),duration:number(value.duration),position:number(value.position)}
}
export async function spotify(action:unknown):Promise<SpotifyState> {
  if(typeof action!=='string' || !Object.hasOwn(commands,action)) throw new Error('Invalid Spotify action.')
  if(process.platform!=='darwin') throw new Error('Spotify desktop controls require macOS.')
  const script=`const player=Application('com.spotify.client');
    ${action==='open' ? commands.open:''}
    if(!player.running()) JSON.stringify({state:'offline'});
    else {
      ${action==='open' ? '':commands[action as keyof typeof commands]}
      const state=player.playerState();
      if(state==='stopped') JSON.stringify({state});
      else {const track=player.currentTrack();JSON.stringify({state,title:track.name(),artist:track.artist(),album:track.album(),duration:track.duration()/1000,position:player.playerPosition()});}
    }`
  try {
    const {stdout}=await execute('/usr/bin/osascript',['-l','JavaScript','-e',script],{timeout:8000,maxBuffer:32768})
    return spotifyState(JSON.parse(stdout.trim()))
  } catch(error) {
    const message=String(error)
    if(/-1743|not authorized|not permitted/i.test(message)) throw new Error('Allow Sarin’s Swarm to control Spotify in macOS Settings → Privacy & Security → Automation, then reconnect.')
    if(/-10814|not found|Can.t get application/i.test(message)) throw new Error('Install the Spotify desktop app, then connect again.')
    throw new Error('Spotify could not be reached. Open Spotify and reconnect.')
  }
}
