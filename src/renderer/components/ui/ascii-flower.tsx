import { ambientResting, beat, onAmbientChange } from '../../lib/ambient'
import {useEffect,useRef} from 'react'
import {useThemedPreferences,useSystemReducedMotion} from '../../lib/preferences'
import branch from '../../assets/botanical-branch.webp'
import {useNowPlayingColor} from '../../lib/now-playing'

const bayer=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5]
const characters=' .:+*#@'
const MAX_PIXELS=1_400_000

/** Rasterize the original botanical art into glyphs once per resize, then sway
 * cached strips on the shared decoration beat. No per-frame image readback or character allocation. */
/** `paused` holds the last frame while panes cover the flower, so it costs nothing unseen. */
export default function AsciiFlower({paused=false}:{paused?:boolean}) {
  const ref=useRef<HTMLCanvasElement>(null)
  const {reducedMotion,animationSpeed,accentColor,backgroundColor,flowerGlow,flowerPointer,nowPlayingGlow,splashNightMode}=useThemedPreferences(),systemReduced=useSystemReducedMotion()
  const playing=useNowPlayingColor(),tint=nowPlayingGlow ? playing:undefined
  const still=reducedMotion||systemReduced||animationSpeed===0||paused
  useEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d')
    if(!ctx)return
    let alive=true,frame=0,resizeFrame=0,last=0
    let paint:((time:number)=>void)|undefined
    let pointer={x:0,y:0},hovering=false
    // The lit point trails the cursor and fades in and out, so the light drifts rather than snaps.
    const lit={x:0,y:0,on:0}
    const image=new Image()
    const stop=()=>{cancelAnimationFrame(frame);frame=0}
    const tick=(now:number)=>{
      if(ambientResting()||!alive||still){stop();return}
      if(beat(now)!==last){paint?.(now/1000*animationSpeed);last=beat(now)}
      frame=requestAnimationFrame(tick)
    }
    const resume=()=>{stop();if(paint&&!still&&!ambientResting())frame=requestAnimationFrame(tick)}
    const rebuild=()=>{
      if(!alive||!image.naturalWidth)return
      const bounds=canvas.getBoundingClientRect(),scale=Math.min(1,Math.sqrt(MAX_PIXELS/Math.max(1,bounds.width*bounds.height)))
      const width=Math.max(1,Math.floor(bounds.width*scale)),height=Math.max(1,Math.floor(bounds.height*scale))
      canvas.width=width;canvas.height=height
      const style=getComputedStyle(canvas),cell=Math.max(3,parseFloat(style.getPropertyValue('--size-ascii-cell'))||4)
      const columns=Math.ceil(width/cell),rows=Math.ceil(height/cell)
      const source=document.createElement('canvas');source.width=columns;source.height=rows
      const sample=source.getContext('2d',{willReadFrequently:true})!
      const cover=Math.max(columns/image.naturalWidth,rows/image.naturalHeight)
      sample.drawImage(image,(columns-image.naturalWidth*cover)/2,(rows-image.naturalHeight*cover)/2,image.naturalWidth*cover,image.naturalHeight*cover)
      const pixels=sample.getImageData(0,0,columns,rows).data
      const raster=document.createElement('canvas');raster.width=width;raster.height=height
      const glyph=raster.getContext('2d')!,ink=style.color.match(/[\d.]+/g)?.slice(0,3).map(Number)??[153,217,172]
      glyph.font=`${cell*1.45}px ${style.fontFamily}`;glyph.textAlign='center';glyph.textBaseline='middle'
      let count=0
      for(let y=0;y<rows;y++)for(let x=0;x<columns;x++){
        const index=(y*columns+x)*4,light=(pixels[index]*.2126+pixels[index+1]*.7152+pixels[index+2]*.0722)/255
        if(light<.018)continue
        const dither=(bayer[(y%4)*4+x%4]/16-.5)*.28,value=Math.max(0,Math.min(.999,light*1.25+dither))
        const char=characters[Math.floor(value*characters.length)]
        if(char===' ')continue
        glyph.fillStyle=`rgb(${ink.map(channel=>Math.round(channel*(.35+value*.65))).join(' ')})`
        glyph.fillText(char,x*cell+cell/2,y*cell+cell/2);count++
      }
      const glow=document.createElement('canvas');glow.width=width;glow.height=height
      const halo=glow.getContext('2d')!;halo.filter=`blur(${cell*1.2}px)`;halo.drawImage(raster,0,0)
      // Album art colour, when Spotify is playing: recolour the halo, keep its shape.
      if(tint){halo.filter='none';halo.globalCompositeOperation='source-in';halo.fillStyle=tint;halo.fillRect(0,0,width,height);halo.globalCompositeOperation='source-over'}
      const spot=document.createElement('canvas');spot.width=width;spot.height=height
      const light=spot.getContext('2d')!
      paint=time=>{
        // At night the glyphs float on the panel's glass, so the moonlit valley shows between them.
        ctx.globalAlpha=1;if(splashNightMode)ctx.clearRect(0,0,width,height);else{ctx.fillStyle=style.backgroundColor;ctx.fillRect(0,0,width,height)}
        const wind=still?0:Math.sin(time*.45)*7
        lit.x+=(pointer.x-lit.x)*.12;lit.y+=(pointer.y-lit.y)*.12;lit.on+=((hovering&&flowerPointer?1:0)-lit.on)*.08
        ctx.globalAlpha=.16*(1+flowerGlow*(still?.6:.6+.4*Math.sin(time*.9)))
        ctx.drawImage(glow,wind+lit.x*3,lit.y*2)
        ctx.globalAlpha=.88+(still?0:Math.sin(time*.6)*.05)
        for(let y=0;y<height;y+=8){
          const sway=still?0:Math.sin(time*.7+y/height*2.5)*(1-y/height)*9+wind
          const strip=Math.min(8,height-y)
          ctx.drawImage(raster,0,y,width,strip,sway+lit.x*3,y+lit.y*2,width,strip)
        }
        if(flowerGlow>0&&lit.on>.01){
          const cx=(lit.x+.5)*width,cy=(lit.y+.5)*height,radius=Math.max(width,height)*.2
          light.globalCompositeOperation='source-over';light.clearRect(0,0,width,height)
          light.globalAlpha=1;light.drawImage(glow,0,0);light.globalAlpha=.7;light.drawImage(raster,0,0)
          const falloff=light.createRadialGradient(cx,cy,0,cx,cy,radius);falloff.addColorStop(0,'#000');falloff.addColorStop(1,'transparent')
          light.globalAlpha=1;light.globalCompositeOperation='destination-in';light.fillStyle=falloff;light.fillRect(0,0,width,height)
          ctx.globalCompositeOperation='lighter';ctx.globalAlpha=.4*flowerGlow*lit.on;ctx.drawImage(spot,wind,0);ctx.globalCompositeOperation='source-over'
        }
        ctx.globalAlpha=1;canvas.dataset.flowerFrame=String(Number(canvas.dataset.flowerFrame||0)+1)
      }
      canvas.dataset.flowerState='ready';canvas.dataset.flowerCells=String(count);paint(0);resume()
    }
    const resize=()=>{cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(rebuild)}
    const observer=new ResizeObserver(resize);observer.observe(canvas)
    const move=(event:PointerEvent)=>{
      if(still)return
      const bounds=canvas.getBoundingClientRect();pointer={x:(event.clientX-bounds.left)/Math.max(1,bounds.width)-.5,y:(event.clientY-bounds.top)/Math.max(1,bounds.height)-.5};hovering=true
    }
    const leave=()=>{hovering=false}
    const visibility=()=>{if(ambientResting())stop();else{paint?.(0);resume()}}
    const offAmbient=onAmbientChange(visibility)
    canvas.parentElement?.addEventListener('pointermove',move);canvas.parentElement?.addEventListener('pointerleave',leave)
    image.onload=rebuild;image.onerror=()=>{canvas.dataset.flowerState='fallback'};image.src=branch
    return()=>{alive=false;stop();cancelAnimationFrame(resizeFrame);observer.disconnect();canvas.parentElement?.removeEventListener('pointermove',move);canvas.parentElement?.removeEventListener('pointerleave',leave);offAmbient();image.onload=null;image.onerror=null}
  },[still,animationSpeed,accentColor,backgroundColor,flowerGlow,flowerPointer,tint,splashNightMode])
  return <canvas ref={ref} data-ascii-flower data-flower-motion={still?'still':'sway'} aria-hidden="true"/>
}
