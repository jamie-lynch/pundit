/** Puts the video, the drawings and the players together. The live picture and exported video both come from here. */
import type { Mat3, Pt } from '../pitch/geometry.ts'
import type { TurfColour } from '../model.ts'
import { drawGround, drawPeople, drawTop, type Shown, type View } from './shapes.ts'

const VERTEX = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D video, under, over, people;
uniform vec2 pixel;
// Shares of red and green, then how far from them still counts. A limit of 0 means there is no such colour.
uniform vec3 turfA, turfB, turfC;
float unlike(vec2 q, vec3 turf){ return turf.z > 0.0 ? distance(q, turf.xy) / turf.z : 99.0; }
// How unlike the pitch a colour is: 0 is grass, 1 is certainly something else.
float notTurf(vec2 at){
  vec3 c = texture(video, at).rgb * 255.0;
  float s = c.r + c.g + c.b + 1.0;
  vec2 q = c.rg / s;
  float d = min(unlike(q, turfA), min(unlike(q, turfB), unlike(q, turfC))) / (s < 90.0 ? 1.4 : 1.0);
  return smoothstep(0.7, 1.15, d);
}
void main(){
  vec3 c = texture(video, uv).rgb;
  vec4 u = texture(under, uv);
  if (u.a > 0.0) {
    float near = texture(people, uv).r;
    float front = 0.0;
    if (near > 0.0 && turfA.z > 0.0) {
      front = (notTurf(uv) * 2.0 + notTurf(uv + vec2(pixel.x, 0.0)) + notTurf(uv - vec2(pixel.x, 0.0))
             + notTurf(uv + vec2(0.0, pixel.y)) + notTurf(uv - vec2(0.0, pixel.y))) / 6.0;
      front = smoothstep(0.25, 0.7, front) * smoothstep(0.1, 0.6, near);
    }
    c = mix(c, u.rgb + c * (1.0 - u.a), 1.0 - front);
  }
  vec4 t = texture(over, uv);
  o = vec4(t.rgb + c * (1.0 - t.a), 1.0);
}`

export interface Scene extends View {
  picture: TexImageSource | null
  shown: readonly Shown[]
  people: readonly { at: Pt; height: number; width: number }[]
  turf: TurfColour | null
}

export class Compositor {
  readonly canvas: HTMLCanvasElement
  private gl: WebGL2RenderingContext
  private program: WebGLProgram
  private textures: Record<'video' | 'under' | 'over' | 'people', WebGLTexture>
  private layers: Record<'under' | 'over' | 'people', { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; blank: boolean }>
  private last: TexImageSource | null = null

  constructor(canvas = document.createElement('canvas')) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, desynchronized: false })
    if (!gl) throw new Error('This browser can’t use WebGL 2, which Pundit needs to draw.')
    this.gl = gl
    const program = gl.createProgram()
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, source)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'Shader failed')
      gl.attachShader(program, s)
    }
    gl.linkProgram(program)
    gl.useProgram(program)
    this.program = program
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    const p = gl.getAttribLocation(program, 'p')
    gl.enableVertexAttribArray(p)
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
    const texture = (unit: number, name: string) => {
      const t = gl.createTexture()
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, t)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
      gl.uniform1i(gl.getUniformLocation(program, name), unit)
      return t
    }
    this.textures = { video: texture(0, 'video'), under: texture(1, 'under'), over: texture(2, 'over'), people: texture(3, 'people') }
    const layer = () => {
      const l = document.createElement('canvas')
      return { canvas: l, ctx: l.getContext('2d')!, blank: true }
    }
    this.layers = { under: layer(), over: layer(), people: layer() }
  }

  private upload(name: keyof Compositor['textures'], unit: number, from: TexImageSource) {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, this.textures[name])
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, name !== 'video')
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from)
  }

  /** Redraws a layer, or empties it, sending it to the graphics card only when that changes something. */
  private paint(name: 'under' | 'over' | 'people', unit: number, w: number, h: number, draw: ((c: CanvasRenderingContext2D) => void) | null) {
    const l = this.layers[name]
    if (!draw && l.blank) return
    if (l.canvas.width !== w || l.canvas.height !== h) {
      l.canvas.width = w
      l.canvas.height = h
    } else l.ctx.clearRect(0, 0, w, h)
    draw?.(l.ctx)
    l.blank = !draw
    this.upload(name, unit, l.canvas)
  }

  render(scene: Scene): void {
    const { gl, canvas, program } = this
    const { width: w, height: h, shown, picture } = scene
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    gl.viewport(0, 0, w, h)
    if (picture !== this.last) {
      if (picture) this.upload('video', 0, picture)
      this.last = picture
    }
    const under = shown.filter((s) => !s.item.over)
    const over = shown.filter((s) => s.item.over)
    this.paint('under', 1, w, h, under.length ? (c) => under.forEach((s) => drawGround(c, s, scene)) : null)
    this.paint('over', 2, w, h, shown.length ? (c) => {
      over.forEach((s) => drawGround(c, s, scene))
      shown.forEach((s) => drawTop(c, s, scene))
    } : null)
    const small = 480
    const camera: Mat3 | null = scene.camera
    this.paint('people', 3, small, Math.round((small * h) / w), under.length && scene.people.length ? (c) => {
      c.filter = 'blur(1px)'
      drawPeople(c, scene.people, camera, small)
      c.filter = 'none'
    } : null)
    const at = (name: string) => gl.getUniformLocation(program, name)
    ;['turfA', 'turfB', 'turfC'].forEach((name, i) => {
      const { turf } = scene
      const c = turf?.colours[i]
      gl.uniform3f(at(name), c?.[0] ?? 0, c?.[1] ?? 0, turf && c ? (turf.each?.[i] ?? turf.within) : 0)
    })
    gl.uniform2f(at('pixel'), 1 / w, 1 / h)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  /** The browser only allows a few of these at once, so give it back when finished. */
  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
