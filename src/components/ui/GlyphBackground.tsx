import { useEffect, useRef } from 'react'

const CHARACTERS = 'Khalid Abdulkadir Jimale '
const MAX_WAVES = 12
const TRAIL = 12
const VERTEX = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`
const FRAGMENT = `
precision mediump float;
uniform sampler2D atlas;
uniform vec2 size, cell, drift;
uniform float dpr, time, activity;
uniform vec3 color, accent;
uniform vec4 waves[24], trail[12];
float hash(vec2 p) { return fract(sin(mod(dot(p, vec2(127.1, 311.7)), 6.2831853)) * 4375.8545); }
float smoothNoise(vec2 p) {
  vec2 i=floor(p), f=fract(p), u=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),u.x),u.y);
}
float outline(float kind,float a,float phase) {
  if(kind<1.5) { float s=sin(a),c=cos(a); return (2.-2.*s+s*sqrt(abs(c))/(s+1.4))*.42; }
  return 1.+.14*sin(3.*a+phase)+.08*sin(5.*a-phase*1.3);
}
void main() {
  vec2 pixel=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y);
  vec2 index=floor(pixel/cell), point=(index+.5)*cell/dpr;
  float ring=0., hover=0.;
  for(int i=0;i<12;i++) {
    vec4 a=waves[i*2], b=waves[i*2+1];
    if(a.w<=0.) continue;
    vec2 v=point-a.xy; float angle=atan(-v.y,v.x);
    float shape=mix(1.,outline(b.x,angle,b.z),b.y);
    shape*=1.+.07*sin(3.*angle+b.z+b.w)+.05*sin(5.*angle-b.z*1.7-b.w*1.3)+.03*sin(9.*angle+b.w*2.1);
    float d=length(v)-a.z*shape, k=d>0.?d/10.:d/30.;
    ring=max(ring,exp(-k*k)*a.w);
  }
  for(int i=0;i<12;i++) {
    vec4 t=trail[i]; if(t.w<=0.) continue;
    vec2 v=point-t.xy; hover+=t.w*exp(-dot(v,v)/(2.*t.z*t.z));
  }
  hover=min(hover,1.);
  vec2 q=mat2(.82,.57,-.57,.82)*(point-drift);
  float blob=smoothNoise(vec2(q.x/140.,q.y/80.)+vec2(time*.04,0.))*.62
    +smoothNoise(vec2(q.x/62.,q.y/36.)+vec2(3.7,time*.06))*.38;
  float grain=smoothNoise(vec2(q.x/30.,q.y/14.)+vec2(time*.2,7.3));
  float mask=pow(smoothstep(.47-.2*activity,.84,blob*(.82+.24*grain)),2.6);
  float epoch=floor(time*.45);
  float glyph=mod(index.x+index.y*5.+epoch, ${CHARACTERS.length}.);
  vec2 local=fract(pixel/cell);
  float ink=pow(texture2D(atlas,vec2((glyph+local.x)/${CHARACTERS.length}.,local.y)).a,1.7);
  float grey=ink*clamp(.035+.19*mask*(1.+.3*activity)+.3*hover*(.6+.4*mask),0.,1.);
  float blue=ink*ring*.72;
  float alpha=grey+blue-grey*blue;
  gl_FragColor=vec4(color*grey*(1.-blue)+accent*blue,alpha);
}
`

type Wave = { x: number; y: number; start: number; kind: number; phase: number; strength: number }
type Point = { x: number; y: number; t: number }

export default function GlyphBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false })
    if (!gl) return
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)
      if (!shader) return null
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
      gl.deleteShader(shader)
      return null
    }
    const vertex = compile(gl.VERTEX_SHADER, VERTEX)
    const fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT)
    const program = gl.createProgram()
    if (!vertex || !fragment || !program) {
      if (vertex) gl.deleteShader(vertex)
      if (fragment) gl.deleteShader(fragment)
      if (program) gl.deleteProgram(program)
      return
    }
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    gl.deleteShader(vertex)
    gl.deleteShader(fragment)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program); return }
    gl.useProgram(program)
    const buffer = gl.createBuffer(), texture = gl.createTexture()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const u = (name: string) => gl.getUniformLocation(program, name)
    const uniforms = { atlas: u('atlas'), size: u('size'), cell: u('cell'), dpr: u('dpr'), time: u('time'), activity: u('activity'), drift: u('drift'), color: u('color'), accent: u('accent'), waves: u('waves[0]'), trail: u('trail[0]') }
    gl.uniform1i(uniforms.atlas, 0)
    let dpr = 1, cw = 7, ch = 13, time = 0, last = 0, raf = 0, energy = 0, energyAt = 0
    let waves: Wave[] = [], points: Point[] = []
    const waveData = new Float32Array(MAX_WAVES * 8), trailData = new Float32Array(TRAIL * 4)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr))
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr))
      const atlas = document.createElement('canvas')
      const ctx = atlas.getContext('2d')
      if (!ctx) return
      const font = `${11*dpr}px Consolas, monospace`
      ctx.font = font
      cw = Math.max(1, Math.round(ctx.measureText('0').width))
      ch = Math.round(14*dpr)
      atlas.width = cw * CHARACTERS.length
      atlas.height = ch
      ctx.font = font
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#fff'
      for (let i=0;i<CHARACTERS.length;i++) ctx.fillText(CHARACTERS[i],(i+.5)*cw,ch/2)
      gl.bindTexture(gl.TEXTURE_2D,texture)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,atlas)
      draw()
    }
    const draw = () => {
      const light = document.documentElement.dataset.theme === 'light'
      waveData.fill(0); trailData.fill(0)
      waves = waves.filter(w => time-w.start < 4000)
      waves.forEach((w,i) => {
        const age=(time-w.start)/1000
        if(age<=0) return
        const fade=Math.min(1,age/.05)*Math.exp(-Math.max(0,age-.4)/1.3)*Math.min(1,(4-age)/.5)
        waveData.set([w.x,w.y,560*age/(1+.66*age),fade*w.strength,w.kind,.12+.5*Math.min(1,age/2.2),w.phase,age*3],i*8)
      })
      points=points.filter(p=>time-p.t<700)
      points.forEach((p,i)=>{const age=(time-p.t)/700; trailData.set([p.x,p.y,40+25*age,.3*(1-age)**2],i*4)})
      const sec=time/1000
      gl.viewport(0,0,canvas.width,canvas.height)
      gl.uniform2f(uniforms.size,canvas.width,canvas.height)
      gl.uniform2f(uniforms.cell,cw,ch)
      gl.uniform1f(uniforms.dpr,dpr)
      gl.uniform1f(uniforms.time,sec)
      gl.uniform1f(uniforms.activity,energy*Math.exp(-Math.max(0,time-energyAt)/900))
      gl.uniform2f(uniforms.drift,-30*sec,12*sec)
      gl.uniform3f(uniforms.color,...(light?[.12,.25,.43]:[.71,.82,.95]) as [number,number,number])
      gl.uniform3f(uniforms.accent,...(light?[.02,.35,.85]:[.05,.78,1]) as [number,number,number])
      gl.uniform4fv(uniforms.waves,waveData)
      gl.uniform4fv(uniforms.trail,trailData)
      gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawArrays(gl.TRIANGLES,0,3)
    }
    const tick = (now: number) => {
      raf=0
      if (document.hidden || reduced.matches) return
      if (!last || now-last>=30) { time+=last?Math.min(now-last,64):0; last=now; draw() }
      raf=requestAnimationFrame(tick)
    }
    const sync = () => {
      cancelAnimationFrame(raf); raf=0; last=0
      if (!document.hidden && !reduced.matches) raf=requestAnimationFrame(tick)
      else { waves=[]; points=[]; energy=0; draw() }
    }
    const move = (e: PointerEvent) => {
      if (reduced.matches || e.pointerType==='touch') return
      const prev=points.at(-1)
      const distance=prev?Math.hypot(e.clientX-prev.x,e.clientY-prev.y):0
      energy=Math.min(1,energy*Math.exp(-Math.max(0,time-energyAt)/900)+distance/600)
      energyAt=time
      if(prev && distance<18) return
      points=[...points.slice(1-TRAIL),{x:e.clientX,y:e.clientY,t:time}]
    }
    const down = (e: PointerEvent) => {
      if(reduced.matches) return
      const kind=1+Math.floor(Math.random()*2), phase=Math.random()*Math.PI*2
      waves=[...waves.slice(2-MAX_WAVES),{x:e.clientX,y:e.clientY,start:time,kind,phase,strength:1},{x:e.clientX,y:e.clientY,start:time+300,kind,phase,strength:.55}]
    }
    const observer=new ResizeObserver(resize)
    observer.observe(canvas)
    const themeObserver=new MutationObserver(draw)
    themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']})
    window.addEventListener('pointermove',move,{passive:true})
    window.addEventListener('pointerdown',down,{passive:true})
    document.addEventListener('visibilitychange',sync)
    reduced.addEventListener('change',sync)
    resize(); sync()
    return () => {
      cancelAnimationFrame(raf); observer.disconnect(); themeObserver.disconnect()
      window.removeEventListener('pointermove',move)
      window.removeEventListener('pointerdown',down)
      document.removeEventListener('visibilitychange',sync)
      reduced.removeEventListener('change',sync)
      gl.deleteTexture(texture); gl.deleteBuffer(buffer); gl.deleteProgram(program)
    }
  }, [])
  return <canvas ref={canvasRef} className="glyph-background" aria-hidden="true" />
}
