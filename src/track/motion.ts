/** How the camera moved between two frames. */
import { apply, dist, homography, identity, inv, mul, solve, type Mat3, type Pt } from '../pitch/geometry.ts'
import { corners, follow, type Pyramid } from './image.ts'

export function random(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** The mapping most of the points agree on. Players move by themselves, so they get outvoted. */
export function agree(from: readonly Pt[], to: readonly Pt[], within = 1): { h: Mat3; share: number; count: number } | null {
  const n = from.length
  if (n < 12) return null
  const rnd = random(n)
  let best: number[] = []
  for (let i = 0; i < 160; i++) {
    const pick = Array.from({ length: 4 }, () => Math.floor(rnd() * n))
    if (new Set(pick).size < 4) continue
    const h = homography(pick.map((k) => from[k]!), pick.map((k) => to[k]!))
    if (!h) continue
    const ok: number[] = []
    for (let k = 0; k < n; k++) if (dist(apply(h, from[k]!), to[k]!) < within) ok.push(k)
    if (ok.length > best.length) best = ok
    if (best.length > n * 0.9) break
  }
  if (best.length < 10) return null
  let h: Mat3 | null = null
  for (const tight of [within, within * 0.7, within * 0.7]) {
    h = homography(best.map((k) => from[k]!), best.map((k) => to[k]!))
    if (!h) return null
    const now = h
    best = from.map((_, k) => k).filter((k) => dist(apply(now, from[k]!), to[k]!) < tight)
    if (best.length < 10) return null
  }
  return h && { h, share: best.length / n, count: best.length }
}

/** The picture seen by a camera that turned by (pan, tilt, roll) and zoomed, given its focal length in pixels. */
function turn([pan, tilt, roll, zoom, focal]: readonly number[], w: number, h: number): Mat3 {
  const [cx, cy] = [w / 2, h / 2]
  const f = Math.exp(focal!)
  const g = f * Math.exp(zoom!)
  const [cp, sp, ct, st, cr, sr] = [Math.cos(pan!), Math.sin(pan!), Math.cos(tilt!), Math.sin(tilt!), Math.cos(roll!), Math.sin(roll!)]
  const R = mul([cr, -sr, 0, sr, cr, 0, 0, 0, 1], mul([1, 0, 0, 0, ct, -st, 0, st, ct], [cp, 0, sp, 0, 1, 0, -sp, 0, cp]))
  return mul([g, 0, cx, 0, g, cy, 0, 0, 1], mul(R, [1 / f, 0, -cx / f, 0, 1 / f, -cy / f, 0, 0, 1]))
}

/** Fits a turning, zooming camera to pairs of points. The focal length leans towards `focal` when the pairs can't tell. */
export function fitTurn(from: readonly Pt[], to: readonly Pt[], w: number, h: number, focal: number, start: readonly number[] = [0, 0, 0, 0]): { h: Mat3; params: number[] } | null {
  let x = [...start.slice(0, 4), Math.log(focal)]
  const small = [1e-5, 1e-5, 1e-5, 1e-5, 1e-3]
  for (let it = 0; it < 8; it++) {
    const m = turn(x, w, h)
    const bumped = x.map((_, i) => turn(x.map((v, j) => (i === j ? v + small[i]! : v)), w, h))
    const A = Array.from({ length: 5 }, () => new Array<number>(5).fill(0))
    const B = new Array<number>(5).fill(0)
    from.forEach((p, k) => {
      const o = apply(m, p)
      const e = [to[k]![0] - o[0], to[k]![1] - o[1]]
      const weight = 1 / (1 + (e[0]! ** 2 + e[1]! ** 2) / 0.6)
      const J = bumped.map((b, i) => {
        const q = apply(b, p)
        return [(q[0] - o[0]) / small[i]!, (q[1] - o[1]) / small[i]!]
      })
      for (let i = 0; i < 5; i++) {
        B[i]! += weight * (J[i]![0]! * e[0]! + J[i]![1]! * e[1]!)
        for (let j = 0; j < 5; j++) A[i]![j]! += weight * (J[i]![0]! * J[j]![0]! + J[i]![1]! * J[j]![1]!)
      }
    })
    const lean = 8
    A[4]![4]! += lean
    B[4]! += lean * (Math.log(focal) - x[4]!)
    const step = solve(A, B)
    if (!step || step.some((v) => !Number.isFinite(v))) return null
    x = x.map((v, i) => v + Math.max(-0.3, Math.min(0.3, step[i]!)))
    x[4] = Math.max(Math.log(w * 0.5), Math.min(Math.log(w * 12), x[4]!))
    if (Math.max(...step.slice(0, 4).map(Math.abs)) < 1e-7) break
  }
  return { h: turn(x, w, h), params: x }
}

const HOLD = 8

/**
 * Follows the camera through a clip, one frame at a time.
 * Each frame is compared with one a few frames back instead of its neighbour, so small errors don't pile up.
 */
export class Motion {
  private ref: { image: Pyramid; pts: Pt[]; age: number } | null = null
  /** Takes the reference frame to the latest one. */
  private along: Mat3 = identity
  private step: Mat3 = identity
  /** Best guess at the focal length so far, in pixels. */
  private focal = 0

  private set(image: Pyramid): void {
    this.ref = { image, pts: corners(image[0]!), age: 0 }
    this.along = identity
  }

  private compare(image: Pyramid): { h: Mat3; kept: number } | null {
    const { ref } = this
    if (!ref) return null
    const guess = mul(this.step, this.along)
    const went = follow(ref.image, image, ref.pts, (p) => apply(guess, p))
    const a: Pt[] = []
    const b: Pt[] = []
    went.forEach((q, i) => {
      if (q) {
        a.push(ref.pts[i]!)
        b.push(q)
      }
    })
    if (a.length < ref.pts.length * 0.25) return null
    const found = agree(a, b)
    if (!found || found.share <= 0.3 || found.count < 20) return null
    const kept = found.count / ref.pts.length
    // A camera on a stand only turns and zooms. That is far steadier to fit, so use it wherever it explains the picture as well.
    const { width: w, height: h } = image[0]!
    this.focal ||= w * 1.6
    const near = (m: Mat3, within: number) => a.map((_, i) => i).filter((i) => dist(apply(m, a[i]!), b[i]!) < within)
    // Start from the points that agreed, and again from where the camera was already heading.
    const tries = [near(found.h, 1), near(guess, 2.5)].map((start) => {
      let ok = start
      let fit: ReturnType<typeof fitTurn> = null
      for (let i = 0; i < 3 && ok.length >= 12; i++) {
        fit = fitTurn(ok.map((k) => a[k]!), ok.map((k) => b[k]!), w, h, this.focal, fit?.params)
        if (!fit) break
        ok = near(fit.h, 1)
      }
      return { fit, ok }
    })
    const { fit, ok } = tries[1]!.ok.length > tries[0]!.ok.length ? tries[1]! : tries[0]!
    if (fit && ok.length >= found.count * 0.4) {
      // Only a real pan says anything about the focal length.
      const moved = Math.hypot(fit.params[0]!, fit.params[1]!) * this.focal
      this.focal *= (Math.exp(fit.params[4]!) / this.focal) ** Math.min(0.3, moved / 300)
      return { h: fit.h, kept }
    }
    return { h: found.h, kept }
  }

  /** Takes a pixel in the last frame to the same place in this one. Null for the first frame, or when the shot changed. */
  next(image: Pyramid, last: Pyramid | null): Mat3 | null {
    let now = this.compare(image)
    if (!now && last && this.ref && this.ref.image !== last) {
      this.set(last)
      now = this.compare(image)
    }
    if (!now) {
      this.set(image)
      this.step = identity
      return null
    }
    const move = mul(now.h, inv(this.along))
    this.along = now.h
    this.step = move
    if (++this.ref!.age >= HOLD || now.kept < 0.3) this.set(image)
    return move
  }
}
