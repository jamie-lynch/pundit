/** A horse and rider, for the dressage clip. */
import * as THREE from 'three'
import { along, type Path } from './plays.ts'

export interface Mount {
  root: THREE.Group
  /** Moves to where the path is at time t, and says where that is. */
  move: (t: number, dt: number) => [number, number]
}

export function horse(path: Path, [coat, breeches]: readonly [string, string]): Mount {
  const mat = (color: string) => new THREE.MeshLambertMaterial({ color })
  const [bay, black, white, skin] = [mat('#4a2c1b'), mat('#17120f'), mat('#f0eee8'), mat('#c98d6b')]
  const [jacket, legs] = [mat(coat), mat(breeches)]
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  const shadow = <T extends THREE.Object3D>(o: T) => {
    o.castShadow = true
    return o
  }
  const ball = (to: THREE.Object3D, m: THREE.Material, r: number, [x, y, z]: number[], [sx, sy, sz] = [1, 1, 1]) => {
    const b = shadow(new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), m))
    b.position.set(x!, y!, z!)
    b.scale.set(sx!, sy!, sz!)
    to.add(b)
  }
  /** A rounded limb from one place to another, which can get thinner. */
  const limb = (to: THREE.Object3D, m: THREE.Material, from: number[], end: number[], r0: number, r1 = r0) => {
    const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...end)]
    const l = shadow(new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), 12), m))
    l.position.copy(a).add(b).multiplyScalar(0.5)
    l.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
    to.add(l)
    ball(to, m, r0, from)
    ball(to, m, r1, end)
  }

  // Forward is +z. The withers are 1.65 m up.
  ball(body, bay, 0.37, [0, 1.27, 0], [0.86, 0.95, 2])
  ball(body, bay, 0.36, [0, 1.3, 0.5], [0.8, 1.08, 1.05])
  ball(body, bay, 0.4, [0, 1.32, -0.56], [0.86, 1, 1.15])
  limb(body, bay, [0, 1.42, 0.66], [0, 2.04, 1.16], 0.24, 0.13)
  limb(body, bay, [0, 2.06, 1.2], [0, 1.66, 1.5], 0.12, 0.075)
  limb(body, black, [0, 1.62, 0.5], [0, 2.17, 1.07], 0.045)
  for (const s of [-1, 1]) limb(body, bay, [s * 0.06, 2.14, 1.16], [s * 0.07, 2.28, 1.17], 0.035, 0.01)
  limb(body, black, [0, 1.42, -0.98], [0, 0.75, -1.2], 0.05, 0.09)
  ball(body, white, 0.38, [0, 1.32, -0.02], [0.92, 0.96, 0.72])
  limb(body, black, [0, 1.66, -0.2], [0, 1.66, 0.14], 0.1)

  // The rider, sitting up.
  limb(body, jacket, [0, 1.78, -0.05], [0, 2.16, -0.05], 0.16, 0.17)
  ball(body, skin, 0.105, [0, 2.42, -0.02], [0.95, 1.2, 1])
  ball(body, black, 0.135, [0, 2.48, -0.03], [1, 0.85, 1.15])
  for (const s of [-1, 1]) {
    limb(body, jacket, [s * 0.2, 2.14, -0.05], [s * 0.23, 1.87, 0.06], 0.06, 0.05)
    limb(body, jacket, [s * 0.23, 1.87, 0.06], [s * 0.09, 1.78, 0.34], 0.05, 0.04)
    limb(body, legs, [s * 0.14, 1.72, -0.02], [s * 0.38, 1.38, 0.2], 0.1, 0.08)
    limb(body, black, [s * 0.38, 1.38, 0.2], [s * 0.37, 0.94, 0.02], 0.075, 0.055)
  }

  // Each leg swings from the top, and folds in the middle.
  const leg = (x: number, y: number, z: number, hind: boolean) => {
    const top = new THREE.Group()
    top.position.set(x, y, z)
    limb(top, bay, [0, 0, 0], [0, -0.5, 0], hind ? 0.15 : 0.11, 0.07)
    const low = new THREE.Group()
    low.position.set(0, -0.5, 0)
    limb(low, hind ? white : black, [0, 0, 0], [0, 0.5 - y + 0.08, 0], 0.055, 0.045)
    const hoof = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.1, 12), black))
    hoof.position.set(0, 0.5 - y + 0.05, 0.02)
    low.add(hoof)
    top.add(low)
    body.add(top)
    return { top, low }
  }
  // In canter the legs land one after another: a hind, then a pair, then the leading foreleg.
  const gait = [
    { ...leg(-0.19, 1.15, -0.68, true), after: 0 },
    { ...leg(0.19, 1.15, -0.68, true), after: 0.22 },
    { ...leg(-0.17, 1.1, 0.56, false), after: 0.3 },
    { ...leg(0.17, 1.1, 0.56, false), after: 0.52 },
  ]
  let stride = 0
  return {
    root,
    move(t, dt) {
      const [x, y] = along(path, t)
      const [a, b] = [along(path, t - 0.12), along(path, t + 0.12)]
      const [vx, vy] = [(b[0] - a[0]) / 0.24, (b[1] - a[1]) / 0.24]
      stride += (dt * Math.hypot(vx, vy)) / 3.3
      for (const l of gait) {
        const p = (stride - l.after) * 2 * Math.PI
        l.top.rotation.x = -Math.sin(p) * 0.55
        l.low.rotation.x = Math.max(0.03, Math.cos(p)) * 1.15
      }
      const p = stride * 2 * Math.PI
      body.rotation.x = Math.sin(p) * 0.06
      body.position.y = 0.05 + Math.cos(p) * 0.05
      root.position.set(x, 0, -y)
      root.rotation.y = Math.atan2(vx, -vy)
      return [x, y]
    },
  }
}
