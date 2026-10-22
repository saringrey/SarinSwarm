import { useEffect, useRef } from 'react'
import { usePreferences } from '../../lib/preferences'

/** Canvas engraving: project a lit sphere into latitude/longitude hatch lines. */
export default function EngravedSphere() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const prefs = usePreferences()
  useEffect(() => {
    const node = canvas.current!
    const ctx = node.getContext('2d')
    if (!ctx) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0, last = 0, angle = -0.25, tilt = 0.13, size = 1, dragging = false
    let pointerX = 0, pointerY = 0, lightX = 0.75, lightY = -0.3
    let dirty = true
    const ink = getComputedStyle(node).color
    const animate = () => prefs.setupAnimation && !prefs.reducedMotion && !motion.matches && !document.hidden
    function paint() {
      if (!ctx) return
      const ratio = Math.min(devicePixelRatio || 1, 2)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, size, size)
      const radius = size * 0.445, center = size / 2
      const buckets = Array.from({length:8}, () => new Path2D())
      const ca = Math.cos(angle), sa = Math.sin(angle), ct = Math.cos(tilt), st = Math.sin(tilt)
      function project(latitude: number, longitude: number) {
        const x = Math.cos(latitude) * Math.sin(longitude), y = Math.sin(latitude), z = Math.cos(latitude) * Math.cos(longitude)
        const rx = x * ca + z * sa, rz = z * ca - x * sa
        const ry = y * ct - rz * st, depth = y * st + rz * ct
        return {x:center + rx * radius, y:center + ry * radius, z:depth,
          shade:Math.max(0, Math.min(7, Math.floor((rx * lightX + ry * lightY + depth * 0.45 + 0.55) * 5)))}
      }
      function line(points: ReturnType<typeof project>[]) {
        for (let i = 1; i < points.length; i++) {
          const a = points[i-1], b = points[i]
          if (a.z < 0 || b.z < 0) continue
          const path = buckets[b.shade]
          path.moveTo(a.x,a.y); path.lineTo(b.x,b.y)
        }
      }
      const detail = prefs.setupDetail
      for (let i = 0; i < detail; i++) {
        line(Array.from({length:65}, (_,j) => project(-Math.PI/2 + j*Math.PI/64, i*Math.PI*2/detail)))
      }
      for (let i = 1; i < Math.round(detail * 0.65); i++) {
        const latitude = -Math.PI/2 + i*Math.PI/Math.round(detail * 0.65)
        line(Array.from({length:97}, (_,j) => project(latitude, j*Math.PI*2/96)))
      }
      ctx.strokeStyle = ink
      buckets.forEach((path,i) => {
        ctx.globalAlpha = 0.12 + i/7 * 0.88
        ctx.lineWidth = (0.35 + (i/7)**2 * 2) * size/360
        ctx.stroke(path)
      })
      ctx.globalAlpha = 0.3; ctx.lineWidth = size/600
      ctx.beginPath(); ctx.arc(center,center,radius,0,Math.PI*2); ctx.stroke()
      ctx.globalAlpha = 1
    }
    function tick(time: number) {
      if ((dirty || time - last > 30) && !document.hidden) {
        if (animate() && !dragging) { angle += Math.min(time-last,50) * 0.00008 * prefs.setupSpeed; dirty = true }
        if (dirty) {paint(); dirty = false}
        last = time
      }
      if (animate() || dragging) frame = requestAnimationFrame(tick)
      else frame = 0
    }
    function wake() {dirty = true; if (!frame) frame = requestAnimationFrame(tick)}
    const resize = new ResizeObserver(() => {
      size = Math.max(1,node.getBoundingClientRect().width)
      const ratio = Math.min(devicePixelRatio || 1,2)
      node.width = Math.round(size*ratio); node.height = Math.round(size*ratio)
      wake()
    })
    resize.observe(node)
    function move(e: PointerEvent) {
      const box = node.getBoundingClientRect()
      lightX = (e.clientX-box.left)/box.width*2-1
      lightY = (e.clientY-box.top)/box.height*2-1
      if (dragging) {angle += (e.clientX-pointerX)*0.009; tilt = Math.max(-0.8,Math.min(0.8,tilt+(e.clientY-pointerY)*0.006))}
      pointerX = e.clientX; pointerY = e.clientY; wake()
    }
    function down(e: PointerEvent) { if(e.button !== 0) return; dragging = true; pointerX=e.clientX; pointerY=e.clientY; node.setPointerCapture(e.pointerId); node.focus(); wake() }
    function up() {dragging = false; wake()}
    function leave() {if(!dragging) {lightX=0.75;lightY=-0.3;wake()}}
    function key(e: KeyboardEvent) {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key)) return
      e.preventDefault()
      if(e.key==='Home') {angle=-0.25;tilt=0.13}
      else if(e.key==='ArrowLeft' || e.key==='ArrowRight') angle += e.key==='ArrowLeft' ? -0.15 : 0.15
      else tilt = Math.max(-0.8,Math.min(0.8,tilt+(e.key==='ArrowUp' ? -0.1 : 0.1)))
      wake()
    }
    node.addEventListener('pointermove',move); node.addEventListener('pointerdown',down)
    node.addEventListener('pointerup',up); node.addEventListener('lostpointercapture',up)
    node.addEventListener('pointerleave',leave); node.addEventListener('keydown',key)
    motion.addEventListener('change',wake); document.addEventListener('visibilitychange',wake)
    wake()
    return () => {
      cancelAnimationFrame(frame); resize.disconnect()
      node.removeEventListener('pointermove',move); node.removeEventListener('pointerdown',down)
      node.removeEventListener('pointerup',up); node.removeEventListener('lostpointercapture',up)
      node.removeEventListener('pointerleave',leave); node.removeEventListener('keydown',key)
      motion.removeEventListener('change',wake); document.removeEventListener('visibilitychange',wake)
    }
  }, [prefs.setupAnimation,prefs.setupSpeed,prefs.setupDetail,prefs.reducedMotion])
  return <canvas ref={canvas} data-engraved-sphere tabIndex={0} role="img"
    aria-label="Interactive engraved sphere. Move to relight, drag or use arrow keys to rotate. Home resets the view."
    style={{display:'block',width:'100%',aspectRatio:'1',color:'var(--color-text-primary)',cursor:'grab',touchAction:'none',borderRadius:'var(--radius-container)'}} />
}
