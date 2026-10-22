import {useEffect,useRef,type ComponentProps} from 'react'
import {Button} from '@astryxdesign/core'
import {usePreferences,useSystemReducedMotion} from '../../lib/preferences'

/** Retain Astryx action, loading, ref and keyboard semantics with the supplied particle treatment. */
export function ParticleButton({children,variant='secondary',...props}:ComponentProps<typeof Button>) {
  const kind=props.className?.split(/\s+/).includes('launcher-item')?'tile':'text'
  return <Button {...props} variant={variant} data-particle-button data-metal-button={kind} data-metal-variant={variant}>{children??props.label}</Button>
}

/** One idle-until-click layer also covers buttons supplied by Astryx menus and dialogs. */
export function ButtonParticles() {
  const ref=useRef<HTMLCanvasElement>(null)
  const {reducedMotion,animationSpeed,buttonParticles}=usePreferences(),systemReduced=useSystemReducedMotion()
  const still=!buttonParticles||reducedMotion||systemReduced||animationSpeed===0
  useEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d')
    if(!ctx||still)return
    let frame=0
    let bursts:{x:number;y:number;at:number;color:string}[]=[]
    const clear=()=>{cancelAnimationFrame(frame);frame=0;bursts=[];ctx.clearRect(0,0,innerWidth,innerHeight);canvas.dataset.particles='0'}
    const resize=()=>{
      clear();const scale=Math.min(devicePixelRatio||1,2)
      canvas.width=Math.round(innerWidth*scale);canvas.height=Math.round(innerHeight*scale);ctx.setTransform(scale,0,0,scale,0,0)
    }
    const draw=(now:number)=>{
      ctx.clearRect(0,0,innerWidth,innerHeight)
      bursts=bursts.filter(burst=>now-burst.at<750*animationSpeed)
      for(const burst of bursts)for(let i=0;i<6;i++){
        const t=Math.max(0,Math.min(1,(now-burst.at)/(650*animationSpeed)-i*.025))
        const x=burst.x+(i%2?1:-1)*(18+i*7)*t,y=burst.y-(24+i*5)*t+12*t*t
        ctx.globalAlpha=Math.sin(t*Math.PI)*(1-t);ctx.fillStyle=burst.color
        ctx.beginPath();ctx.arc(x,y,(1.2+i%2*.35)*Math.sin(t*Math.PI),0,Math.PI*2);ctx.fill()
      }
      ctx.globalAlpha=1;canvas.dataset.particles=String(bursts.length*6)
      frame=bursts.length?requestAnimationFrame(draw):0
    }
    const click=(event:MouseEvent)=>{
      const button=event.target instanceof Element?event.target.closest('button,[role="button"]'):null
      if(!(button instanceof HTMLElement)||button.matches(':disabled,[aria-disabled="true"]')||document.hidden)return
      const bounds=button.getBoundingClientRect()
      bursts=[...bursts.slice(-7),{x:bounds.left+bounds.width/2,y:bounds.top+bounds.height/2,at:performance.now(),color:getComputedStyle(canvas).color}]
      canvas.dataset.particles=String(bursts.length*6)
      if(!frame)frame=requestAnimationFrame(draw)
    }
    const visibility=()=>{if(document.hidden)clear()}
    resize();document.addEventListener('click',click,true);document.addEventListener('visibilitychange',visibility);window.addEventListener('resize',resize)
    return()=>{clear();document.removeEventListener('click',click,true);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('resize',resize)}
  },[still,animationSpeed])
  return <canvas ref={ref} data-button-particles data-particles="0" aria-hidden="true"/>
}
