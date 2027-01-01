/**
 * Runs tracking on the demo clips and compares it with the exact positions they were made from.
 * node scripts/measure.ts [sport] [--hard] [--colour] [--reuse] [--every n] [--save]
 *   --hard adds blur, noise and heavy compression first.
 *   --colour finds players by colour instead of with the model.
 *   --save keeps the result as the demo clip's tracking.
 *   --reuse takes the players found last time, to try out joining them into paths.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import * as ort from 'onnxruntime-web'
import { apply, dist, inv, project, type Mat3, type Pt } from '../src/pitch/geometry.ts'
import { lineUp } from '../src/pitch/level.ts'
import { pack } from '../src/model.ts'
import { sports, type SportId } from '../src/pitch/sports.ts'
import { followCamera } from '../src/track/camera.ts'
import { buildTracking, Surveyor, toPicture } from '../src/track/clip.ts'
import { snap } from '../src/track/lines.ts'
import { linkPlayers } from '../src/track/link.ts'
import { random } from '../src/track/motion.ts'
import { findFigures, toPlayers } from '../src/track/model.ts'
import { findPlayers, findTurf, groundOf, inPlay, type Player, type Turf } from '../src/track/players.ts'

ort.env.wasm.numThreads = 1
const session = await ort.InferenceSession.create(readFileSync('public/models/yolox_nano.onnx'))
const W = 960
const H = 540
const args = process.argv.slice(2)
const hard = args.includes('--hard')
const byColour = args.includes('--colour')
const reuse = args.includes('--reuse')
const every = args.includes('--every') ? Number(args[args.indexOf('--every') + 1]) : 3
const list = args.filter((a): a is SportId => a in sports)

async function* read(file: string) {
  const ff = spawn('ffmpeg', ['-loglevel', 'error', '-threads', '1', '-i', file, '-vf', `scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'])
  const size = W * H * 4
  let held: Buffer[] = []
  let have = 0
  for await (const chunk of ff.stdout) {
    held.push(chunk)
    have += chunk.length
    if (have < size) continue
    let all = Buffer.concat(held)
    while (all.length >= size) {
      yield { width: W, height: H, data: new Uint8Array(all.subarray(0, size)) }
      all = all.subarray(size)
    }
    held = [all]
    have = all.length
  }
}

const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / (a.length || 1)
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)] ?? NaN

for (const id of list.length ? list : (Object.keys(sports) as SportId[])) {
  const sport = sports[id]
  const truth = JSON.parse(readFileSync(`scenes/truth/${id}.json`, 'utf8')) as { fps: number; actors: { team: string }[]; frames: { homography: number[]; players: Pt[] }[] }
  const small = (h: Mat3): Mat3 => h.map((v, i) => (i < 6 ? v / 2 - h[6 + (i % 3)]! / 2 : v)) // Pixel centres sit half a pixel in.
  const real = truth.frames.map((f) => small(f.homography))
  let file = `public/clips/${id}.mp4`
  if (hard) {
    mkdirSync('work', { recursive: true })
    const out = `work/${id}-hard.mp4`
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', 'scale=1280:720,gblur=sigma=1.3,noise=alls=14:allf=t,eq=contrast=0.85:saturation=0.7', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '34', out])
    file = out
  }
  const markings = sport.markings(sport.size)
  const ground = groundOf(sport, sport.size)

  const began = performance.now()
  const surveyor = new Surveyor()
  for await (const image of read(file)) surveyor.add(image)
  const { moves, lines } = surveyor.survey
  const t1 = performance.now()

  // Line up the middle frame as a person would: a few pixels out at every point.
  const mid = Math.floor(real.length / 2)
  const rnd = random(5)
  const seen = sport.landmarks(sport.size).map((l) => [l.at, apply(real[mid]!, l.at)] as const).filter(([, q]) => q[0] > 5 && q[1] > 5 && q[0] < W - 5 && q[1] < H - 5)
  const byHand = lineUp(sport, seen.map(([p]) => p), seen.map(([, q]) => [q[0] + (rnd() - 0.5) * 5, q[1] + (rnd() - 0.5) * 5]), W, H)!
  const snapped = !markings.some((m) => !m.unpainted && !m.boards) ? { h: byHand } : snap(byHand, lines[mid]!, markings, { reach: 9, steps: 12, hold: 0.02, ...(sport.level && { level: 'fresh' }) })
  const camera = followCamera(moves, lines, new Map([[mid, snapped.h]]), markings, sport.level)
  const t2 = performance.now()

  // How far a drawing would be from where it belongs, over the visible pitch.
  const grid: Pt[] = []
  for (let gx = 0.05; gx < 1; gx += 0.1) for (let gy = 0.1; gy < 1; gy += 0.1) grid.push([gx * W, gy * H])
  const offBy = (h: Mat3, f: number) =>
    grid.flatMap((g) => {
      const p = apply(inv(real[f]!), g)
      // In cricket, most of the game happens far outside the lines.
      if (!inPlay(p, ground)) return []
      return [[dist(apply(h, p), g) * 2, dist(apply(inv(h), g), p)] as const]
    })
  const errs = camera.map((c, f) => (c ? offBy(c.h, f) : null))
  const lost = errs.filter((e) => !e).length
  const px = errs.flatMap((e) => e?.map((v) => v[0]) ?? [])
  const metres = errs.flatMap((e) => e?.map((v) => v[1]) ?? [])
  const shake: number[] = []
  for (let f = 1; f < camera.length; f++) {
    const [a, b] = [camera[f - 1], camera[f]]
    if (!a || !b) continue
    for (const g of grid) {
      const p = apply(inv(real[f]!), g)
      const [e, o] = [apply(b.h, p), apply(a.h, p)]
      const [e2, o2] = [g, apply(real[f - 1]!, p)]
      shake.push(2 * Math.hypot(e[0] - o[0] - e2[0] + o2[0], e[1] - o[1] - e2[1] + o2[1]))
    }
  }

  const t3 = performance.now()
  const cache = `work/found-${id}${hard ? '-hard' : ''}${byColour ? '-colour' : ''}.json`
  let turf: Turf | null = null
  let players: Player[][] = reuse && existsSync(cache) ? JSON.parse(readFileSync(cache, 'utf8')) : []
  if (!players.length) {
    let i = 0
    for await (const image of read(file)) {
      const c = i % every ? null : camera[i]
      i++
      if (!c) {
        players.push([])
        continue
      }
      if (!turf || i % 25 < every) turf = findTurf(image, c.h, ground)
      players.push(byColour ? findPlayers(image, c.h, ground, turf) : toPlayers(await findFigures(session, ort, image, ground.follows), image, c.h, ground, turf))
    }
    mkdirSync('work', { recursive: true })
    writeFileSync(cache, JSON.stringify(players))
  }
  players = players.map((p, f) => (f % every ? [] : p))
  const tracks = linkPlayers(players, camera.map((c) => c?.h ?? null), truth.fps, every)
  const t4 = performance.now()
  if (args.includes('--save') && turf) {
    const tracking = buildTracking(0, camera.map((c) => c && { h: toPicture(c.h), fit: c.fit }), players, truth.fps, every, turf)
    writeFileSync(`public/clips/${id}.json`, JSON.stringify(pack(tracking)))
  }

  let [shown, found, extra, covered, alive] = [0, 0, 0, 0, 0]
  let looked = 0
  const off: number[] = []
  let changes = 0
  const owner = truth.actors.map(() => new Map<number, number>())
  const last = truth.actors.map(() => -1)
  truth.frames.forEach((fr, f) => {
    const h = real[f]!
    const visible = fr.players.map((p) => {
      const q = project(h, p)
      const [x, y] = [q[0] / q[2], q[1] / q[2]]
      return q[2] > 0 && x > 14 && x < W - 14 && y > 40 && y < H - 4
    })
    const back = camera[f] && inv(camera[f]!.h)
    const spots = back ? players[f]!.map((p) => apply(back, p.foot)) : []
    const now = tracks.flatMap((t) => (t.points[f - t.start] ? [{ id: t.id, at: t.points[f - t.start]!.at }] : []))
    const near = (at: Pt, list2: Pt[]) => list2.reduce((b, q, k) => (dist(q, at) < b[0] ? [dist(q, at), k] : b), [Infinity, -1] as [number, number])
    fr.players.forEach((p, a) => {
      if (!visible[a]) return
      shown++
      if (f % every === 0) {
        looked++
        if (near(p, spots)[0] < 1.2) found++
      }
      // Stay with the same path while it is still on the player.
      const same = now.find((n) => n.id === last[a] && dist(n.at, p) < 1.2)
      const k = near(p, now.map((n) => n.at))[1]
      const pick = same ?? now[k]
      if (pick && dist(pick.at, p) < 1.2) {
        covered++
        off.push(dist(pick.at, p))
        const t = pick.id
        owner[a]!.set(t, (owner[a]!.get(t) ?? 0) + 1)
        if (last[a] !== -1 && last[a] !== t) changes++
        last[a] = t
      }
    })
    spots.forEach((s) => {
      alive++
      if (near(s, fr.players)[0] > 1.5) extra++
    })
  })
  const mainShare = mean(owner.filter((o) => o.size).map((o) => Math.max(...o.values()) / [...o.values()].reduce((s, v) => s + v, 0)))
  const secs = camera.length / truth.fps
  console.log(
    [
      `${id}${hard ? ' (hard)' : ''}`,
      `  camera   by hand ${mean(offBy(byHand, mid).map((v) => v[0])).toFixed(1)} px → snapped ${mean(offBy(snapped.h, mid).map((v) => v[0])).toFixed(1)} px. Whole clip: mean ${mean(px).toFixed(1)} px / ${mean(metres).toFixed(2)} m, 95% under ${pct(px, 0.95).toFixed(1)} px / ${pct(metres, 0.95).toFixed(2)} m, jitter ${mean(shake).toFixed(2)} px, lost ${lost} frames, fit ${mean(camera.flatMap((c) => c?.fit ?? [])).toFixed(2)}`,
      `  players  found ${((100 * found) / looked).toFixed(1)}%, followed ${((100 * covered) / shown).toFixed(1)}%, wrong ${((100 * extra) / alive).toFixed(1)}%, off by ${mean(off).toFixed(2)} m, same path ${(100 * mainShare).toFixed(1)}%, changes ${changes}, ${tracks.length} paths for ${truth.actors.length} people`,
      `  time     ${((t1 - began) / 1000).toFixed(1)} s motion, ${((t2 - t1) / 1000).toFixed(1)} s camera, ${((t4 - t3) / 1000).toFixed(1)} s players, for ${secs} s of video (px are of 1920)`,
    ].join('\n'),
  )
}
