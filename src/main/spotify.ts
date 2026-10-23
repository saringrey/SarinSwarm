import {execFile} from 'node:child_process'
import {nativeImage} from 'electron'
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
/** Only Spotify's own image CDN, over https. */
export function artworkAllowed(url:unknown):url is string {
  if(typeof url!=='string' || url.length>500) return false
  try {const parsed=new URL(url);return parsed.protocol==='https:' && /(^|\.)scdn\.co$/.test(parsed.hostname)} catch {return false}
}
/** The average of the art's mid-tones, so near-black and near-white edges do not wash the colour out. */
export function dominantColor(bitmap:Buffer):string|undefined {
  let r=0,g=0,b=0,n=0
  for(let i=0;i+3<bitmap.length;i+=4){
    const blue=bitmap[i],green=bitmap[i+1],red=bitmap[i+2],light=(red+green+blue)/3
    if(light<28 || light>235) continue
    r+=red;g+=green;b+=blue;n++
  }
  if(!n) return undefined
  return '#'+[r,g,b].map(total=>Math.round(total/n).toString(16).padStart(2,'0')).join('')
}
const colors=new Map<string,string|undefined>()
async function artworkColor(url:unknown):Promise<string|undefined> {
  if(!artworkAllowed(url)) return undefined
  if(colors.has(url)) return colors.get(url)
  try {
    const response=await fetch(url,{signal:AbortSignal.timeout(4000)})
    if(!response.ok) return undefined
    const image=nativeImage.createFromBuffer(Buffer.from(await response.arrayBuffer())).resize({width:12,height:12})
    const color=dominantColor(image.toBitmap())
    if(colors.size>50) colors.clear()
    colors.set(url,color)
    return color
  } catch {return undefined}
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
      else {const track=player.currentTrack();JSON.stringify({state,title:track.name(),artist:track.artist(),album:track.album(),duration:track.duration()/1000,position:player.playerPosition(),artwork:track.artworkUrl()});}
    }`
  try {
    const {stdout}=await execute('/usr/bin/osascript',['-l','JavaScript','-e',script],{timeout:8000,maxBuffer:32768})
    const raw=JSON.parse(stdout.trim()) as {artwork?:unknown}
    const state=spotifyState(raw)
    return state.state==='offline' || state.state==='stopped' ? state : {...state,color:await artworkColor(raw.artwork)}
  } catch(error) {
    const message=String(error)
    if(/-1743|not authorized|not permitted/i.test(message)) throw new Error('Allow Sarin’s Swarm to control Spotify in macOS Settings → Privacy & Security → Automation, then reconnect.')
    if(/-10814|not found|Can.t get application/i.test(message)) throw new Error('Install the Spotify desktop app, then connect again.')
    throw new Error('Spotify could not be reached. Open Spotify and reconnect.')
  }
}
