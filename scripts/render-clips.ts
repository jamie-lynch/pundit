/**
 * Renders the demo clips, and the exact camera and player positions used to measure tracking.
 * node scripts/render-clips.ts [sport] [--still seconds]
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const FPS = 25
const args = process.argv.slice(2)
const still = args.includes('--still') ? Number(args[args.indexOf('--still') + 1]) : null
const wanted = args.filter((a) => /^(football|union|league|hockey)$/.test(a))
const list = wanted.length ? wanted : ['football', 'union', 'league', 'hockey']

mkdirSync('work', { recursive: true })
const server = await createServer({ server: { port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const url = `${server.resolvedUrls!.local[0]}scenes/index.html`
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

for (const sport of list) {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.error(sport, e))
  await page.goto(url)
  await page.waitForFunction(() => window.scenes)
  const info = await page.evaluate((s) => {
    const scene = window.scenes.build(s as never)
    window.scenes.current = scene
    return { actors: scene.actors, seconds: scene.seconds }
  }, sport)
  const grab = (t: number) =>
    page.evaluate(
      async ([time, dt]) => {
        const scene = window.scenes.current!
        const truth = scene.frame(time!, dt!)
        const blob = await new Promise<Blob>((ok) => scene.canvas.toBlob((b) => ok(b!), 'image/jpeg', 0.97))
        const bytes = new Uint8Array(await blob.arrayBuffer())
        let s = ''
        for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
        return { truth, jpeg: btoa(s) }
      },
      [t, 1 / FPS],
    )
  if (still !== null) {
    writeFileSync(`work/${sport}.jpg`, Buffer.from((await grab(still)).jpeg, 'base64'))
  } else {
    // A keyframe every half second keeps stepping backwards quick.
    const out = `public/clips/${sport}.mp4`
    const enc = spawn('ffmpeg', [
      '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', `${FPS}`, '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-pix_fmt', 'yuv420p', '-g', '12', '-bf', '0', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-movflags', '+faststart', out,
    ], { stdio: ['pipe', 'inherit', 'inherit'] })
    const frames = []
    const total = info.seconds * FPS
    for (let i = 0; i < total; i++) {
      const { truth, jpeg } = await grab(i / FPS)
      frames.push(truth)
      if (!enc.stdin.write(Buffer.from(jpeg, 'base64'))) await new Promise((ok) => enc.stdin.once('drain', ok))
      if (i % 50 === 49) console.log(sport, i + 1, 'of', total)
    }
    enc.stdin.end()
    await new Promise((ok) => enc.on('close', ok))
    const short = JSON.stringify({ fps: FPS, width: 1920, height: 1080, actors: info.actors, frames }, (_, v) => (typeof v === 'number' ? Number(v.toPrecision(9)) : v))
    mkdirSync('scenes/truth', { recursive: true })
    writeFileSync(`scenes/truth/${sport}.json`, short)
  }
  await page.close()
}
await browser.close()
await server.close()
