import { ambientResting, onAmbientChange } from '../../lib/ambient'
import {useEffect,useRef,useSyncExternalStore} from 'react'
import {usePreferences} from '../../lib/preferences'
import {asciiRecipe as recipe} from '../../lib/ascii-recipe'
import photoUrl from '../../assets/ascii-earth.jpg'
import maskUrl from '../../assets/ascii-mask.png'

const MAX_PIXELS=2_400_000
const FRAME_INTERVAL=1000/30
const chars=' .:-=+*#%@'
const clamp=(value: number)=>Math.max(0,Math.min(1,value))
const luminance=(r: number,g: number,b: number)=>.2126*r+.7152*g+.0722*b
const curve=[...recipe.toneCurve].sort((a,b)=>a.x-b.x)
const imageCache=new Map<string,Promise<HTMLImageElement>>()
const motionQuery='(prefers-reduced-motion: reduce)'
function subscribeMotion(notify: ()=>void) {
  const media=window.matchMedia(motionQuery)
  media.addEventListener('change',notify)
  return ()=>media.removeEventListener('change',notify)
}
const motionSnapshot=()=>window.matchMedia(motionQuery).matches
function loadImage(url: string) {
  let image=imageCache.get(url)
  if(!image) {
    image=new Promise<HTMLImageElement>((resolve,reject)=>{
      const source=new Image();source.onload=()=>resolve(source)
      source.onerror=()=>{imageCache.delete(url);reject(new Error('ASCII backdrop image could not load.'))};source.src=url
    })
    imageCache.set(url,image)
  }
  return image
}
function tone(value: number) {
  const index=Math.max(1,curve.findIndex(point=>point.x>=value))
  const left=curve[index-1],right=curve[index]
  return left.y+(right.y-left.y)*clamp((value-left.x)/(right.x-left.x))
}
/** W3C color blending: preserve the source luminance while taking tint hue
 * and saturation, then interpolate at the recipe's tint opacity. */
function adjustColor(input: number[]) {
  let color=input.map(value=>clamp(((value*recipe.brightness/100)-.5)*(recipe.contrast/50)+.5))
  const light=luminance(color[0],color[1],color[2])
  color=color.map(value=>clamp(light+(value-light)*recipe.saturation/100))
  const gray=luminance(color[0],color[1],color[2])
  color=color.map(value=>value*(1-recipe.grayscale/100)+gray*recipe.grayscale/100)
  const tint=[0,89/255,1]
  const sourceLight=luminance(color[0],color[1],color[2]),tintLight=luminance(...tint as [number,number,number])
  let blended=tint.map(value=>value+sourceLight-tintLight)
  const low=Math.min(...blended),high=Math.max(...blended)
  if(low<0) blended=blended.map(value=>sourceLight+(value-sourceLight)*sourceLight/(sourceLight-low))
  if(high>1) blended=blended.map(value=>sourceLight+(value-sourceLight)*(1-sourceLight)/(high-sourceLight))
  return color.map((value,index)=>Math.round(clamp(value*(1-recipe.tintOpacity/100)+blended[index]*recipe.tintOpacity/100)*255))
}
function layer(width: number,height: number) {
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height
  return {canvas,ctx:canvas.getContext('2d')!}
}
interface Cell {x: number;y: number;light: number;tile: HTMLCanvasElement}

/** Canvas2D, bounded backing stores and cached glyph rasters. Photo sampling,
 * edge detection, mask conversion, and color adjustment only run on resize.
 * Animation does no pixel readback and stops when hidden or unmounted. */
export default function AsciiBackground() {
  const ref=useRef<HTMLCanvasElement>(null)
  const systemReduced=useSyncExternalStore(subscribeMotion,motionSnapshot)
  const {reducedMotion}=usePreferences()
  const paused=reducedMotion || systemReduced
  useEffect(()=>{
    const canvas=ref.current!
    const output=canvas.getContext('2d',{alpha:false})
    if(!output) return
    let alive=true,frame=0,last=0,resizeFrame=0
    let paint: ((time: number)=>void)|undefined
    let rebuild: (()=>void)|undefined
    const stop=()=>{cancelAnimationFrame(frame);frame=0}
    const tick=(time: number)=>{
      if(!alive || ambientResting() || paused) {stop();return}
      if(time-last>=FRAME_INTERVAL) {paint?.(time/1000);last=time}
      frame=requestAnimationFrame(tick)
    }
    const resume=()=>{stop();if(paint && !paused && !ambientResting()) frame=requestAnimationFrame(tick)}
    const visibility=()=>{if(ambientResting()) stop();else {paint?.(0);resume()}}
    const offAmbient=onAmbientChange(visibility)
    const observer=new ResizeObserver(()=>{
      cancelAnimationFrame(resizeFrame)
      resizeFrame=requestAnimationFrame(()=>rebuild?.())
    })
    observer.observe(canvas)
    void Promise.all([loadImage(photoUrl),loadImage(maskUrl)]).then(([photo,mask])=>{
      if(!alive) return
      rebuild=()=>{
        const bounds=canvas.getBoundingClientRect()
        const logicalScale=Math.min(1,Math.sqrt(MAX_PIXELS/(bounds.width*bounds.height || 1)))
        const width=Math.max(1,Math.floor(bounds.width*logicalScale)),height=Math.max(1,Math.floor(bounds.height*logicalScale))
        const dpr=Math.min(window.devicePixelRatio||1,Math.sqrt(MAX_PIXELS/(width*height)))
        canvas.width=Math.max(1,Math.floor(width*dpr));canvas.height=Math.max(1,Math.floor(height*dpr))
        const source=layer(width,height)
        source.ctx.fillStyle='black';source.ctx.fillRect(0,0,width,height)
        const scale=Math.max(width/photo.width,height/photo.height)
        source.ctx.drawImage(photo,(width-photo.width*scale)/2,(height-photo.height*scale)/2,photo.width*scale,photo.height*scale)
        const pixels=source.ctx.getImageData(0,0,width,height).data
        const size=recipe.cellSize,columns=Math.ceil(width/size),rows=Math.ceil(height/size)
        const samples: {rgb:number[];light:number}[]=[]
        for(let row=0;row<rows;row++) for(let column=0;column<columns;column++) {
          let r=0,g=0,b=0,count=0
          for(let y=row*size;y<Math.min(height,(row+1)*size);y++) for(let x=column*size;x<Math.min(width,(column+1)*size);x++) {
            const offset=(y*width+x)*4;r+=pixels[offset];g+=pixels[offset+1];b+=pixels[offset+2];count++
          }
          const rgb=[r/count/255,g/count/255,b/count/255]
          samples.push({rgb,light:luminance(...rgb as [number,number,number])})
        }
        const tiles=new Map<string,HTMLCanvasElement>(),cells: Cell[]=[]
        const font=getComputedStyle(canvas).getPropertyValue('--font-family-code') || 'monospace'
        for(let row=0;row<rows;row++) for(let column=0;column<columns;column++) {
          const index=row*columns+column,sample=samples[index]
          // Stable spatial coverage avoids a flickering random mask.
          if(((Math.imul(index+1,1103515245)>>>0)%100)>=recipe.coverage) continue
          const neighbor=(x: number,y: number)=>samples[Math.max(0,Math.min(rows-1,y))*columns+Math.max(0,Math.min(columns-1,x))].light
          const edge=Math.hypot(neighbor(column+1,row)-neighbor(column-1,row),neighbor(column,row+1)-neighbor(column,row-1))
          const light=clamp(tone(sample.light)+edge*recipe.edgeEmphasis/100)
          const glyph=chars[Math.min(chars.length-1,Math.floor(light*(chars.length-1)))]
          if(glyph===' ') continue
          const rgb=adjustColor(sample.rgb).map(value=>Math.round(value/16)*16),key=glyph+rgb.join(',')
          let tile=tiles.get(key)
          if(!tile) {
            const raster=layer(Math.ceil(size*dpr),Math.ceil(size*dpr));tile=raster.canvas
            raster.ctx.scale(dpr,dpr);raster.ctx.font=`${size}px ${font}`
            raster.ctx.textAlign='center';raster.ctx.textBaseline='middle';raster.ctx.fillStyle=`rgb(${rgb.join(' ')})`
            raster.ctx.fillText(glyph,size/2,size/2);tiles.set(key,tile)
          }
          cells.push({x:column*size,y:row*size,light,tile})
        }
        const glyphs=layer(canvas.width,canvas.height),fringe=layer(canvas.width,canvas.height)
        const bloom=layer(Math.max(1,Math.floor(canvas.width/3)),Math.max(1,Math.floor(canvas.height/3)))
        const reveal=layer(width,height),maskLayer=layer(width,height)
        maskLayer.ctx.drawImage(mask,0,0,width,height)
        const maskPixels=maskLayer.ctx.getImageData(0,0,width,height)
        for(let i=0;i<maskPixels.data.length;i+=4) {
          const value=luminance(maskPixels.data[i],maskPixels.data[i+1],maskPixels.data[i+2])
          maskPixels.data[i+3]=recipe.mask.invert ? 255-value:value
          maskPixels.data[i]=maskPixels.data[i+1]=maskPixels.data[i+2]=255
        }
        maskLayer.ctx.putImageData(maskPixels,0,0)
        reveal.ctx.drawImage(source.canvas,0,0);reveal.ctx.globalCompositeOperation='destination-in';reveal.ctx.drawImage(maskLayer.canvas,0,0)
        const ambience=layer(width,height)
        if(recipe.lights.enabled) for(const point of recipe.lights.points) {
          const radius=width*point.radius/100,x=width*point.x,y=height*point.y
          const glow=ambience.ctx.createRadialGradient(x,y,0,x,y,radius)
          glow.addColorStop(0,`rgb(0 89 255 / ${point.intensity/100*.22})`);glow.addColorStop(1,'transparent')
          ambience.ctx.fillStyle=glow;ambience.ctx.fillRect(0,0,width,height)
        }
        const vignette=output.createRadialGradient(width/2,height/2,height*.15,width/2,height/2,Math.hypot(width,height)/2)
        vignette.addColorStop(0,'transparent');vignette.addColorStop(1,`rgb(0 0 0 / ${recipe.pfx.vignette.intensity/100})`)
        paint=(time: number)=>{
          glyphs.ctx.setTransform(dpr,0,0,dpr,0,0);glyphs.ctx.clearRect(0,0,width,height)
          const phase=time*recipe.animSpeed.intensity/100
          for(const cell of cells) {
            const wave=Math.sin(cell.x/width*8+cell.y/height*5-phase)*recipe.animIntensity.intensity/100
            glyphs.ctx.globalAlpha=clamp(.8+wave*.2)
            glyphs.ctx.drawImage(cell.tile,cell.x,cell.y+wave*size*.15,size,size)
          }
          glyphs.ctx.globalAlpha=1
          output.setTransform(dpr,0,0,dpr,0,0);output.globalCompositeOperation='source-over';output.globalAlpha=1;output.filter='none'
          output.fillStyle='black';output.fillRect(0,0,width,height)
          output.globalCompositeOperation=recipe.styleBlend
          if(recipe.pfx.bloom.enabled) {
            bloom.ctx.clearRect(0,0,bloom.canvas.width,bloom.canvas.height)
            bloom.ctx.drawImage(glyphs.canvas,0,0,bloom.canvas.width,bloom.canvas.height)
            output.globalAlpha=recipe.pfx.bloom.intensity/100;output.filter=`blur(${size*.4}px)`
            output.drawImage(bloom.canvas,0,0,width,height);output.filter='none';output.globalAlpha=1
          }
          if(recipe.pfx.chromatic.enabled) {
            const offset=recipe.pfx.chromatic.intensity/100*4
            for(const [color,direction] of [['#ff244d',-1],['#00caff',1]] as const) {
              fringe.ctx.globalCompositeOperation='source-over';fringe.ctx.clearRect(0,0,fringe.canvas.width,fringe.canvas.height);fringe.ctx.drawImage(glyphs.canvas,0,0)
              fringe.ctx.globalCompositeOperation='source-in';fringe.ctx.fillStyle=color;fringe.ctx.fillRect(0,0,fringe.canvas.width,fringe.canvas.height)
              output.globalAlpha=recipe.pfx.chromatic.intensity/100*.35;output.drawImage(fringe.canvas,offset*direction,0,width,height)
            }
            output.globalAlpha=1
          }
          output.drawImage(glyphs.canvas,0,0,width,height);output.drawImage(ambience.canvas,0,0)
          output.globalCompositeOperation='source-over'
          if(recipe.pfx.scanLines.enabled) {
            output.fillStyle=`rgb(0 0 0 / ${recipe.pfx.scanLines.intensity/100*.3})`
            for(let y=0;y<height;y+=3) output.fillRect(0,y,width,1)
          }
          if(recipe.pfx.vignette.enabled) {output.fillStyle=vignette;output.fillRect(0,0,width,height)}
          if(recipe.mask.enabled) output.drawImage(reveal.canvas,0,0)
          canvas.dataset.motion=paused ? 'still':'wave'
        }
        paint(0);resume()
      }
      rebuild()
    }).catch(error=>{if(alive) console.error(error)})
    return ()=>{alive=false;stop();cancelAnimationFrame(resizeFrame);observer.disconnect();offAmbient()}
  },[paused])
  return <canvas ref={ref} data-ascii-background aria-hidden="true" style={{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none'}} />
}
