/** The window viewers see: the picture and the drawings, and never anything else. */
interface Screens {
  getScreenDetails?: () => Promise<{ screens: { availLeft: number; availTop: number; availWidth: number; availHeight: number }[]; currentScreen: unknown }>
}

export class Output {
  private win: Window | null = null
  private ctx: CanvasRenderingContext2D | null = null
  private closed: () => void
  constructor(closed: () => void) {
    this.closed = closed
    addEventListener('pagehide', () => this.win?.close())
  }

  async open(): Promise<boolean> {
    if (this.win && !this.win.closed) {
      this.win.focus()
      return true
    }
    // Put it on another screen if there is one and the browser can say where.
    let place = 'width=1280,height=720'
    try {
      const d = await (window as Screens).getScreenDetails?.()
      const other = d?.screens.find((s) => s !== d.currentScreen)
      if (other) place = `left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`
    } catch {
      // They said no, so they can move it themselves.
    }
    const w = window.open('', 'pundit-output', `popup,${place}`)
    if (!w) return false
    this.win = w
    const d = w.document
    d.title = 'Pundit output'
    d.documentElement.lang = 'en-GB'
    d.head.innerHTML = '<style>html,body{margin:0;height:100%;background:#000;overflow:hidden;cursor:none}canvas{display:block;width:100%;height:100%;object-fit:contain}</style>'
    d.body.replaceChildren(d.createElement('canvas'))
    this.ctx = d.querySelector('canvas')!.getContext('2d', { alpha: false })
    const full = () => {
      if (d.fullscreenElement) void d.exitFullscreen()
      else void d.documentElement.requestFullscreen().catch(() => {})
    }
    d.ondblclick = full
    w.onkeydown = (e) => {
      if (e.key.toLowerCase() === 'f') full()
    }
    const watch = setInterval(() => {
      if (!w.closed) return
      clearInterval(watch)
      this.win = this.ctx = null
      this.closed()
    }, 500)
    return true
  }
  close(): void {
    this.win?.close()
  }
  show(from: HTMLCanvasElement): void {
    const { ctx } = this
    if (!ctx || !this.win || this.win.closed) return
    if (ctx.canvas.width !== from.width || ctx.canvas.height !== from.height) {
      ctx.canvas.width = from.width
      ctx.canvas.height = from.height
    }
    ctx.drawImage(from, 0, 0)
  }
}
