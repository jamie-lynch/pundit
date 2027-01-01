/** Draws one of the demo plays in 3D. scripts/render-clips.ts asks for a frame at a time. */
import * as THREE from 'three'
import { sports, type SportId } from '../src/pitch/sports.ts'
import { horse, type Mount } from './horse.ts'
import { along, plays, type Actor, type Play } from './plays.ts'

const W = 1920
const H = 1080

function random(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

interface Figure {
  actor: Actor
  root: THREE.Group
  lean: THREE.Group
  bat: THREE.Object3D | null
  limbs: Record<'legL' | 'legR' | 'shinL' | 'shinR' | 'armL' | 'armR' | 'foreL' | 'foreR', THREE.Object3D>
  gait: number
  facing: number | null
}

export function build(id: SportId) {
  const play: Play = plays[id]
  const sport = sports[id]
  const { length: L, width: PW } = sport.size
  const rnd = random(7 + id.length * 13)
  const world = (x: number, y: number, z = 0) => new THREE.Vector3(x, z, -y)

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setSize(W, H, false)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 0.8
  document.body.append(renderer.domElement)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#1c2028')

  scene.add(new THREE.HemisphereLight('#dfeaff', play.surround, play.light.sky))
  const sun = new THREE.DirectionalLight('#fff3dd', play.light.sun)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 200 })
  sun.shadow.bias = -0.0006
  scene.add(sun, sun.target)

  // The pitch, painted from the same markings the app draws with.
  const margin = id === 'cricket' ? 62 : id === 'dressage' ? 20 : 8
  const x0 = -sport.inGoal - margin
  const across = PW + margin * 2
  const length = L + (sport.inGoal + margin) * 2
  const px = 8192 / length
  const paint = document.createElement('canvas')
  paint.width = 8192
  paint.height = Math.round(across * px)
  const g = paint.getContext('2d')!
  g.fillStyle = play.surround
  g.fillRect(0, 0, paint.width, paint.height)
  const X = (x: number) => (x - x0) * px
  const Y = (y: number) => (PW + margin - y) * px
  const stripes = 18
  /** Hard, even floors: little wear, and thinner lines. */
  const floor = id === 'hockey' || id === 'basketball' || id === 'tennis'
  const endOn = sport.view === 'end'
  if (id === 'cricket') {
    g.save()
    g.beginPath()
    g.ellipse(X(L / 2), Y(PW / 2), 61 * px, 59 * px, 0, 0, 7)
    g.clip()
    for (let i = 0, x = -60; x < L + 60; x += 6, i++) {
      g.fillStyle = play.grass[i % 2]!
      g.fillRect(X(x), 0, 6 * px + 1, paint.height)
    }
    g.restore()
  }
  for (let i = 0; i < stripes && id !== 'cricket'; i++) {
    g.fillStyle = play.grass[i % 2]!
    const from = -sport.inGoal
    const w = (L + sport.inGoal * 2) / stripes
    g.fillRect(X(from + i * w), Y(PW), w * px + 1, PW * px)
  }
  if (play.key) {
    g.fillStyle = play.key
    for (const x of [0, L - 5.8]) g.fillRect(X(x), Y(PW / 2 + 2.45), 5.8 * px, 4.9 * px)
  }
  const worn = id === 'tennis' ? 60000 : floor ? 9000 : 160000
  for (let i = 0; i < worn; i++) {
    g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${rnd() * 0.09})` : `rgba(255,255,190,${rnd() * 0.07})`
    const r = 1 + rnd() * 4
    g.beginPath()
    g.ellipse(rnd() * paint.width, rnd() * paint.height, r * (1 + rnd() * 2), r, rnd() * 3, 0, 7)
    g.fill()
  }
  g.strokeStyle = 'rgba(248,250,244,0.94)'
  g.lineWidth = (id === 'hockey' ? 0.075 : floor ? 0.05 : 0.11) * px
  for (const m of sport.markings(sport.size)) {
    // The strip is painted below, and an arena has boards instead of lines.
    if (m.unpainted || id === 'cricket' || id === 'dressage') continue
    const m2 = m.dashed ? (id === 'hockey' ? [0.3 * px, 1.5 * px] : [1.6 * px, 1.6 * px]) : []
    g.setLineDash(m2)
    g.beginPath()
    m.points.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))))
    g.stroke()
  }
  const turf = new THREE.CanvasTexture(paint)
  turf.colorSpace = THREE.SRGBColorSpace
  turf.anisotropy = 16
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(length, across), new THREE.MeshLambertMaterial({ map: turf }))
  ground.rotation.x = -Math.PI / 2
  ground.position.copy(world(L / 2, PW / 2))
  ground.receiveShadow = true
  scene.add(ground)

  const mat = (color: string) => new THREE.MeshLambertMaterial({ color })
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
    b.position.copy(world(x, y, z))
    scene.add(b)
    return b
  }

  if (id === 'cricket') {
    // The strip, by itself so that its thin lines are sharp.
    const c = document.createElement('canvas')
    const k = 160
    const long = L + 5
    c.width = long * k
    c.height = PW * k
    const s = c.getContext('2d')!
    s.fillStyle = '#c9b184'
    s.fillRect(0, 0, c.width, c.height)
    for (let i = 0; i < 9000; i++) {
      s.fillStyle = rnd() < 0.5 ? `rgba(90,70,30,${rnd() * 0.16})` : `rgba(255,250,225,${rnd() * 0.16})`
      s.beginPath()
      s.ellipse(rnd() * c.width, rnd() * c.height, 3 + rnd() * 26, 1 + rnd() * 4, 0, 0, 7)
      s.fill()
    }
    s.strokeStyle = '#f8faf4'
    s.lineWidth = 0.05 * k
    for (const m of sport.markings(sport.size).filter((m) => !m.unpainted)) {
      s.beginPath()
      m.points.forEach(([x, y], i) => s[i ? 'lineTo' : 'moveTo']((x + 2.5) * k, (PW - y) * k))
      s.stroke()
    }
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 16
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(long, PW), new THREE.MeshLambertMaterial({ map: t, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }))
    strip.rotation.x = -Math.PI / 2
    strip.position.copy(world(L / 2, PW / 2, 0.004))
    strip.receiveShadow = true
    scene.add(strip)
    const rope = new THREE.Mesh(new THREE.TorusGeometry(1, 0.0022, 6, 160), mat('#f4f4f0'))
    rope.scale.set(60, 58, 60)
    rope.rotation.x = Math.PI / 2
    rope.position.copy(world(L / 2, PW / 2, 0.1))
    scene.add(rope)
  }
  if (id === 'dressage') {
    const rail = mat('#f6f6f2')
    const low = (from: number, to: number, y: number) => box(to - from, 0.3, 0.07, rail, (from + to) / 2, y, 0.15)
    for (const y of [0, PW]) for (let x = 0; x < L; x += 3) low(x + 0.04, x + 2.96, y).castShadow = true
    for (const x of [0, L]) for (let y = 0; y < PW; y += 2) if (x || y < 8 || y > 10) box(0.07, 0.3, 1.92, rail, x, y + 1, 0.15)
    for (const { letter, at } of sport.landmarks(sport.size)) {
      if (!letter) continue
      const c = document.createElement('canvas')
      c.width = c.height = 128
      const b = c.getContext('2d')!
      b.fillStyle = '#fbfbf8'
      b.fillRect(0, 0, 128, 128)
      b.fillStyle = '#14161c'
      b.font = '800 104px Arial, sans-serif'
      b.textAlign = 'center'
      b.fillText(letter, 64, 101)
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.SRGBColorSpace
      const atEnd = at[0] === 0 || at[0] === L
      const out = (v: number, most: number) => (v === 0 ? -0.7 : v === most ? most + 0.7 : v)
      const sign = box(0.62, 0.62, 0.3, new THREE.MeshLambertMaterial({ map: t }), atEnd ? out(at[0], L) : at[0], atEnd ? at[1] : out(at[1], PW), 0.34)
      if (atEnd) sign.rotation.y = Math.PI / 2
      sign.castShadow = true
    }
    for (const [x, y] of [[L + 5.5, PW / 2], [L / 2, PW + 5.5]] as const) {
      box(2.6, 2.3, 2, mat('#e9e6dc'), x, y, 1.15).castShadow = true
      box(2.64, 0.7, 2.04, mat('#2b3440'), x, y, 1.6)
      box(3, 0.16, 2.4, mat('#31553d'), x, y, 2.4)
    }
  }

  // Advertising boards and two stands of people.
  const names = ['PUNDIT', 'CHALK & CO', 'NORTHGATE', 'HARBOUR FM', 'TAP TO DRAW', 'PUNDIT']
  const board = (text: string, i: number) => {
    const c = document.createElement('canvas')
    c.width = 512
    c.height = 64
    const b = c.getContext('2d')!
    const [bg, fg] = ([['#ffdb1f', '#141412'], ['#141412', '#ffdb1f'], ['#0d3b66', '#fff'], ['#fff', '#b3122b']] as const)[i % 4]!
    b.fillStyle = bg
    b.fillRect(0, 0, 512, 64)
    b.fillStyle = fg
    b.font = '800 46px Arial, sans-serif'
    b.textAlign = 'center'
    b.fillText(text, 256, 49)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return new THREE.MeshLambertMaterial({ map: t })
  }
  const edge = id === 'tennis' ? 7.4 : id === 'basketball' ? 3.4 : id === 'cricket' ? 61 : id === 'dressage' ? 12 : 5.5
  const wide = id === 'cricket' ? 64 : 0
  for (let i = 0, x = -10 - wide; x < L + 14 + wide; x += 8, i++) box(7.96, 1, 0.12, board(names[i % 6]!, i), x + 4, PW + edge, 0.5)
  const end = L + sport.inGoal + edge
  for (let i = 0, y = -6 - wide; y < PW + edge - 2; y += 8, i++) box(7.96, 1, 0.12, board(names[(i + 2) % 6]!, i + 1), end, y + 4, 0.5).rotation.y = -Math.PI / 2

  if (endOn) for (let i = 0, x = -2 - wide; x < L + 10 + wide; x += 8, i++) box(7.96, 1, 0.12, board(names[(i + 3) % 6]!, i + 2), x + 4, -edge, 0.5).rotation.y = Math.PI

  const people: THREE.Matrix4[] = []
  const rows = id === 'dressage' ? 9 : 26
  const step = mat('#5b606b')
  for (let r = 0; r < rows; r++) {
    const z = 1.2 + r * 0.55
    const back = edge + 3 + r * 0.85
    box(L + 60 + wide * 2, z, 0.85, step, L / 2, PW + back, z / 2)
    box(0.85, z, PW + 40 + wide * 2, step, end + 3 + r * 0.85, PW / 2, z / 2)
    for (let x = -28 - wide; x < L + 28 + wide; x += 0.62)
      if (rnd() < 0.88) people.push(new THREE.Matrix4().setPosition(world(x + rnd() * 0.2, PW + back, z + 0.35)))
    if (endOn) {
      box(L + 60 + wide * 2, z, 0.85, step, L / 2, -back, z / 2)
      for (let x = -4; x < L + 28 + wide; x += 0.62) if (rnd() < 0.88) people.push(new THREE.Matrix4().setPosition(world(x + rnd() * 0.2, -back, z + 0.35)))
    }
    for (let y = -15 - wide; y < PW + 6 + wide; y += 0.62)
      if (rnd() < 0.86) people.push(new THREE.Matrix4().setPosition(world(end + 3 + r * 0.85, y + rnd() * 0.2, z + 0.35)))
  }
  const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.7, 0.3), mat('#fff'), people.length)
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 6, 5), mat('#fff'), people.length)
  const clothes = ['#2b3140', '#3c4250', '#6d7280', play.kit.home[0], play.kit.home[0], '#8a3b3b', '#e6e2d8', '#344b6b', play.kit.away[0], '#20242c']
  const skins = ['#8d5a3c', '#e0ac8a', '#5b3726', '#c98d6b', '#f0c3a4']
  people.forEach((m, i) => {
    bodies.setMatrixAt(i, m)
    bodies.setColorAt(i, new THREE.Color(clothes[Math.floor(rnd() * clothes.length)]))
    heads.setMatrixAt(i, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.5, 0)))
    heads.setColorAt(i, new THREE.Color(skins[Math.floor(rnd() * skins.length)]))
  })
  scene.add(bodies, heads)

  // Goals and posts.
  const white = mat('#f6f6f6')
  const tube = (from: THREE.Vector3, to: THREE.Vector3, r: number, m: THREE.Material = white) => {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, from.distanceTo(to), 10), m)
    t.position.copy(from).add(to).multiplyScalar(0.5)
    t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())
    t.castShadow = true
    scene.add(t)
  }
  for (const side of [0, L]) {
    const out = side ? 1 : -1
    const m = PW / 2
    if (id === 'football' || id === 'hockey') {
      const [half, high, deep] = id === 'football' ? [3.66, 2.44, 2] : [1.83, 2.14, 1.2]
      tube(world(side, m - half), world(side, m - half, high), 0.06)
      tube(world(side, m + half), world(side, m + half, high), 0.06)
      tube(world(side, m - half, high), world(side, m + half, high), 0.06)
      const net = new THREE.LineBasicMaterial({ color: '#dfe4ea', transparent: true, opacity: 0.55 })
      const pts: THREE.Vector3[] = []
      for (let i = 0; i <= 24; i++) {
        const y = m - half + (i / 24) * half * 2
        pts.push(world(side, y, high), world(side + out * deep, y, 0))
      }
      for (let i = 1; i <= 10; i++) {
        const k = i / 10
        const [x, z] = [side + out * deep * k, high * (1 - k)]
        pts.push(world(x, m - half, z), world(x, m + half, z), world(side, m - half, z), world(x, m - half, z), world(side, m + half, z), world(x, m + half, z))
      }
      scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), net))
    } else if (id === 'basketball') {
      const x = (v: number) => (side ? L - v : v)
      const post = mat('#23324a')
      box(0.5, 1.9, 0.5, post, x(-1.6), m, 0.95)
      tube(world(x(-1.6), m, 1.8), world(x(1.05), m, 3.5), 0.1, post)
      box(0.05, 1.05, 1.8, new THREE.MeshLambertMaterial({ color: '#eef4fa', transparent: true, opacity: 0.55 }), x(1.2), m, 3.42)
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.02, 8, 24), mat('#e2541b'))
      ring.rotation.x = Math.PI / 2
      ring.position.copy(world(x(1.575), m, 3.05))
      scene.add(ring)
      const strings: THREE.Vector3[] = []
      for (let i = 0; i < 12; i++) {
        const [a, b] = [(i / 12) * Math.PI * 2, ((i + 1) / 12) * Math.PI * 2]
        strings.push(world(x(1.575) + 0.23 * Math.cos(a), m + 0.23 * Math.sin(a), 3.05), world(x(1.575) + 0.13 * Math.cos(b), m + 0.13 * Math.sin(b), 2.62))
      }
      scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(strings), new THREE.LineBasicMaterial({ color: '#ffffff' })))
    } else if (id === 'tennis') {
      if (side) continue
      const [x, out, low] = [L / 2, 0.91, 0.914]
      tube(world(x, -out), world(x, -out, 1.07), 0.05, mat('#20302a'))
      tube(world(x, PW + out), world(x, PW + out, 1.07), 0.05, mat('#20302a'))
      for (const y of [-out, m]) tube(world(x, y, y < 0 ? 1.04 : low), world(x, y < 0 ? m : PW + out, y < 0 ? low : 1.04), 0.035)
      const cloth: THREE.Vector3[] = []
      const top = (y: number) => low + (0.126 * Math.abs(y - m)) / (m + out)
      for (let y = -out; y <= PW + out; y += 0.07) cloth.push(world(x, y, 0), world(x, y, top(y)))
      for (let z = 0.06; z < 0.9; z += 0.07) cloth.push(world(x, -out, z), world(x, PW + out, z))
      scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(cloth), new THREE.LineBasicMaterial({ color: '#15191c', transparent: true, opacity: 0.6 })))
    } else if (id === 'cricket') {
      for (const y of [-0.1, 0, 0.1]) tube(world(side, m + y), world(side, m + y, 0.71), 0.019, mat('#e9c540'))
    } else if (id === 'union' || id === 'league') {
      const half = id === 'union' ? 2.8 : 2.75
      tube(world(side, m - half), world(side, m - half, 12), 0.08)
      tube(world(side, m + half), world(side, m + half, 12), 0.08)
      tube(world(side, m - half, 3), world(side, m + half, 3), 0.07)
      const pad = mat(play.kit.home[0])
      for (const y of [m - half, m + half]) box(0.42, 1.8, 0.42, pad, side, y, 0.9).castShadow = true
    }
  }

  // Players, built from rounded limbs.
  const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10)
  const shirtNumber = (n: number, bg: string, fg: string) => {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const b = c.getContext('2d')!
    b.fillStyle = bg
    b.fillRect(0, 0, 64, 64)
    b.fillStyle = fg
    b.font = '800 50px Arial, sans-serif'
    b.textAlign = 'center'
    b.fillText(String(n), 32, 50)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return new THREE.MeshLambertMaterial({ map: t })
  }
  const figure = (actor: Actor, i: number): Figure => {
    const { kit } = play
    const [shirt, shorts] = (
      { home: kit.home, away: kit.away, homeKeeper: [kit.homeKeeper, kit.homeKeeper], awayKeeper: [kit.awayKeeper, kit.awayKeeper], referee: [kit.referee ?? '#1b1b1f', '#1b1b1f'] } as const
    )[actor.team]
    const skin = mat(skins[(i * 7) % skins.length]!)
    const kitMat = mat(shirt)
    const shortsMat = mat(shorts)
    const trousers = id === 'cricket'
    const sock = mat(trousers ? (actor.bats ? '#f2f1ec' : shorts) : actor.team === 'referee' ? '#1b1b1f' : shirt)
    const boot = mat('#17181b')
    const size = 0.96 + ((i * 37) % 10) / 100
    const build = id === 'union' || id === 'league' ? 1.12 : 1
    const root = new THREE.Group()
    const lean = new THREE.Group()
    root.add(lean)
    root.scale.set(size * build, size, size * build)
    const part = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const p = new THREE.Mesh(geo, m)
      p.position.set(x, y, z)
      p.castShadow = true
      parent.add(p)
      return p
    }
    const joint = (parent: THREE.Object3D, x: number, y: number, z: number) => {
      const j = new THREE.Group()
      j.position.set(x, y, z)
      parent.add(j)
      return j
    }
    part(lean, capsule(0.19, 0.34), kitMat, 0, 1.22, 0).scale.set(1.1, 1, 0.72)
    part(lean, capsule(0.18, 0.1), shortsMat, 0, 0.93, 0).scale.set(1.05, 1, 0.8)
    part(lean, new THREE.SphereGeometry(0.115, 14, 12), skin, 0, 1.68, 0.02).scale.y = 1.2
    part(lean, new THREE.CylinderGeometry(0.055, 0.06, 0.12, 8), skin, 0, 1.53, 0)
    const hair = mat(['#1d1512', '#3b2619', '#a67b45', '#15110f'][i % 4]!)
    part(lean, new THREE.SphereGeometry(0.12, 12, 8, 0, 7, 0, 1.7), hair, 0, 1.71, -0.015).scale.y = 1.15
    if (actor.number) {
      const plate = part(lean, new THREE.PlaneGeometry(0.24, 0.26), shirtNumber(actor.number, shirt, new THREE.Color(shirt).getHSL({ h: 0, s: 0, l: 0 }).l > 0.45 ? '#16181d' : '#ffffff'), 0, 1.28, -0.145)
      plate.rotation.y = Math.PI
      plate.castShadow = false
    }
    const leg = (s: number) => {
      const hip = joint(lean, s * 0.1, 0.9, 0)
      part(hip, capsule(0.082, 0.28), trousers ? shortsMat : skin, 0, -0.22, 0)
      part(hip, capsule(0.1, 0.12), shortsMat, 0, -0.1, 0)
      const knee = joint(hip, 0, -0.44, 0)
      // Batters wear pads.
      part(knee, capsule(actor.bats ? 0.095 : trousers ? 0.07 : 0.06, 0.3), sock, 0, -0.2, actor.bats ? 0.03 : 0)
      part(knee, new THREE.BoxGeometry(0.1, 0.08, 0.25), boot, 0, -0.42, 0.05)
      return [hip, knee] as const
    }
    const arm = (s: number) => {
      const shoulder = joint(lean, s * 0.24, 1.42, 0)
      part(shoulder, capsule(0.06, 0.16), kitMat, 0, -0.11, 0)
      const elbow = joint(shoulder, 0, -0.27, 0)
      part(elbow, capsule(0.042, 0.2), skin, 0, -0.12, 0)
      return [shoulder, elbow] as const
    }
    const [legL, shinL] = leg(-1)
    const [legR, shinR] = leg(1)
    const [armL, foreL] = arm(-1)
    const [armR, foreR] = arm(1)
    if (id === 'hockey' && actor.team !== 'referee') {
      const stick = part(foreR, new THREE.BoxGeometry(0.045, 0.92, 0.03), mat('#e8e23a'), 0, -0.62, 0.1)
      stick.rotation.x = -0.5
    }
    if (id === 'tennis') {
      const grip = part(foreR, new THREE.CylinderGeometry(0.018, 0.018, 0.34, 8), mat('#1b1b1f'), 0, -0.42, 0)
      const head = part(foreR, new THREE.TorusGeometry(0.13, 0.014, 6, 20), mat('#d8412f'), 0, -0.72, 0)
      head.scale.y = 1.25
      grip.castShadow = false
    }
    let bat: THREE.Object3D | null = null
    if (actor.bats) {
      const helmet = part(lean, new THREE.SphereGeometry(0.145, 14, 10, 0, 7, 0, 1.9), kitMat, 0, 1.72, 0.01)
      helmet.scale.y = 1.1
      bat = joint(lean, 0, 0.98, 0.3)
      part(bat, new THREE.CylinderGeometry(0.018, 0.018, 0.3, 8), mat('#1b1b1f'), 0, -0.1, 0)
      part(bat, new THREE.BoxGeometry(0.05, 0.56, 0.11), mat('#e6cf9c'), 0, -0.5, 0)
    }
    scene.add(root)
    return { actor, root, lean, bat, limbs: { legL, legR, shinL, shinR, armL, armR, foreL, foreR }, gait: i, facing: null }
  }
  const figures = play.actors.filter((p) => !p.horse).map(figure)
  const mounts: Mount[] = play.actors.filter((p) => p.horse).map(({ path }) => horse(path, play.kit.home))
  for (const m of mounts) scene.add(m.root)

  const ball = new THREE.Mesh(new THREE.SphereGeometry(id === 'hockey' ? 0.075 : id === 'tennis' || id === 'cricket' ? 0.05 : 0.12, 16, 12), mat(id === 'hockey' ? '#f4f23c' : id === 'tennis' ? '#dcf03a' : id === 'cricket' ? '#ffffff' : id === 'basketball' ? '#d4632a' : '#ffffff'))
  if (id === 'union' || id === 'league') ball.scale.set(1.35, 1, 1)
  ball.castShadow = true
  if (play.ball) scene.add(ball)

  const camera = new THREE.PerspectiveCamera(20, W / H, 1, 400)
  const [cx, cy, cz] = play.stand
  camera.position.copy(world(cx, -cy, cz))

  /** Moves everything to time t and draws it. Call it with t going up, so the running looks right. */
  function frame(t: number, dt: number) {
    const [bx, by, bz] = along(play.ball ?? [[0, 0, 0]], t)
    ball.position.copy(world(bx, by, bz + 0.1))
    ball.rotation.z -= dt * 9
    const riders = mounts.map((m) => m.move(t, dt))
    const people = figures.map((f) => {
      const [x, y] = along(f.actor.path, t)
      const [px1, py1] = along(f.actor.path, t - 0.12)
      const [px2, py2] = along(f.actor.path, t + 0.12)
      const [vx, vy] = [(px2 - px1) / 0.24, (py2 - py1) / 0.24]
      const speed = Math.hypot(vx, vy)
      const toBall = Math.atan2(bx - x, -(by - y))
      // A right-hander stands side on, until they have hit it. The other batter watches.
      const waiting = typeof f.actor.bats === 'number' && t < f.actor.bats + 0.35
      const want = waiting ? Math.PI : speed > 1.2 ? Math.atan2(vx, -vy) : toBall
      f.facing ??= want
      const turn = Math.atan2(Math.sin(want - f.facing), Math.cos(want - f.facing))
      f.facing += Math.max(-7 * dt, Math.min(7 * dt, turn))
      f.gait += (dt * speed * Math.PI * 2) / (1.3 + speed * 0.32)
      const k = Math.min(1, speed / 7)
      const s = Math.sin(f.gait)
      const swing = 0.12 + k * 0.78
      const { limbs } = f
      const amp = speed < 0.4 ? 0.08 : swing
      limbs.legL.rotation.x = -s * amp
      limbs.legR.rotation.x = s * amp
      limbs.shinL.rotation.x = Math.max(0.08, Math.cos(f.gait) * -amp * 1.5 + 0.25 * k)
      limbs.shinR.rotation.x = Math.max(0.08, Math.cos(f.gait) * amp * 1.5 + 0.25 * k)
      limbs.armL.rotation.set(s * amp * 0.9, 0, -0.14)
      limbs.armR.rotation.set(-s * amp * 0.9, 0, 0.14)
      limbs.foreL.rotation.x = -0.35 - k * 1.1
      limbs.foreR.rotation.x = -0.35 - k * 1.1
      f.lean.rotation.x = 0.05 + k * 0.2 + (id === 'hockey' ? 0.22 : 0)
      f.lean.position.y = Math.abs(s) * 0.04 * k
      const { bowls, bats } = f.actor
      if (bowls !== undefined && Math.abs(t - bowls) < 0.42) {
        // The arm comes over the top, straight, and lets go at the highest point.
        limbs.armR.rotation.set(Math.PI * (1 + (t - bowls) / 0.42), 0, 0.1)
        limbs.foreR.rotation.x = 0
        limbs.armL.rotation.x = -2.2 * Math.max(0, -(t - bowls) / 0.42)
      }
      if (f.bat) {
        const since = typeof bats === 'number' ? t - bats : 9
        if (since < 0.35) {
          const ready = Math.max(0, Math.min(1, (since + 0.7) / 0.45))
          const through = Math.max(0, Math.min(1, (since + 0.16) / 0.4))
          f.bat.rotation.set(0, 0, -1.9 * ready + through * 3.9)
          limbs.armL.rotation.set(-0.75 - through * 0.7, 0, -0.1)
          limbs.armR.rotation.set(-0.75 - through * 0.7, 0, 0.1)
          limbs.foreL.rotation.x = limbs.foreR.rotation.x = -0.5
          f.lean.rotation.x = 0.28
        } else f.bat.rotation.set(-1.1, 0, 0.5)
      }
      f.root.position.copy(world(x, y))
      f.root.rotation.y = f.facing
      return [x, y]
    })
    const players = [...people, ...riders]
    const [tx, ty, fov] = along(play.camera as [number, number, number, number][], t)
    const shake = (a: number, b: number) => Math.sin(t * a + b) * 0.05 + Math.sin(t * a * 2.7 + b * 3) * 0.025
    camera.fov = fov
    camera.updateProjectionMatrix()
    camera.lookAt(world(tx + shake(1.7, 1), ty + shake(1.3, 4)))
    camera.updateMatrixWorld()
    const [lx, ly, lz] = play.light.angle
    sun.target.position.copy(world(tx, ty))
    sun.position.copy(sun.target.position).add(new THREE.Vector3(lx, ly, lz))
    renderer.render(scene, camera)
    // Where each pitch position lands in the picture, as a 3×3 matrix in pixels.
    const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements
    const row = (r: number) => [m[r]!, -m[8 + r]!, m[12 + r]!]
    const [r0, r1, r3] = [row(0), row(1), row(3)]
    const homography = [...r0.map((v, i) => ((v + r3[i]!) * W) / 2), ...r1.map((v, i) => ((r3[i]! - v) * H) / 2), ...r3]
    return { homography, players, ball: [bx, by, bz] }
  }
  return { frame, actors: [...play.actors].sort((p, q) => Number(!!p.horse) - Number(!!q.horse)).map(({ team, number }) => ({ team, number })), seconds: play.seconds, canvas: renderer.domElement }
}

declare global {
  interface Window {
    scenes: { build: typeof build; current?: ReturnType<typeof build> }
  }
}
window.scenes = { build }
