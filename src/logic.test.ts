import { describe, expect, it } from 'vitest'
import { anchorAt, cameraAt, correct, trailOf, whereIs } from './follow.ts'
import { pack, unpack, type Clip, type Item, type Tracking } from './model.ts'
import { ribbon, tidy } from './draw/shapes.ts'
import type { Pt } from './pitch/geometry.ts'
import { fromFile, toFile } from './storage.ts'
import { ageAt, frameAt, lengthOf, setFreeze, timeOf, trim } from './timeline.ts'
import { parseTimecode, rateOf, readClipList } from './touchline.ts'

const item = (start: number, end: number | null = null): Item => ({
  id: `i${start}`, kind: 'arrow', space: 'picture', points: [[0, 0], [1, 1]], follow: [], ink: 'main', filled: false, text: '', over: false, frame: 0, start, end,
})
const clip = (change: Partial<Clip> = {}): Clip => ({
  id: 'c', name: 'Clip', note: '', source: { kind: 'demo', url: 'x' }, fps: 25, width: 1920, height: 1080, total: 250, first: 0, last: 249,
  sport: null, size: null, lineups: [], tracking: null, items: [], freezes: [], thumb: '', ...change,
})

describe('the finished clip', () => {
  const c = clip({ first: 50, last: 149, freezes: [{ id: 'a', frame: 100, seconds: 3 }] })
  it('adds freezes to the length', () => expect(lengthOf(c)).toBeCloseTo(7))
  it('holds the frame, then carries on', () => {
    expect(frameAt(c, 0).frame).toBe(50)
    expect(frameAt(c, 1.96).frame).toBe(99)
    expect(frameAt(c, 2)).toEqual({ frame: 100, freeze: 'a' })
    expect(frameAt(c, 4.99)).toEqual({ frame: 100, freeze: 'a' })
    expect(frameAt(c, 5)).toEqual({ frame: 100, freeze: null })
    expect(frameAt(c, 5.04).frame).toBe(101)
    expect(frameAt(c, 99).frame).toBe(149)
  })
  it('agrees with itself both ways for every frame', () => {
    for (let f = 50; f < 150; f++) expect(frameAt(c, timeOf(c, f)).frame).toBe(f)
  })
  it('moves later drawings when a freeze is added, resized and removed', () => {
    const start = clip({ items: [item(1), item(4), item(6, 8)] })
    const one = setFreeze(start, 100, 3)
    // Frame 100 is 4 seconds in. The drawing made on it shows as the freeze begins.
    expect(one.items.map((i) => i.start)).toEqual([1, 4, 9])
    expect(one.items[2]!.end).toBe(11)
    const two = setFreeze(one, 100, 5)
    expect(two.items.map((i) => i.start)).toEqual([1, 4, 11])
    expect(two.freezes).toHaveLength(1)
    const none = setFreeze(two, 100, 0)
    expect(none.items.map((i) => i.start)).toEqual([1, 4, 6])
    expect(none.freezes).toEqual([])
  })
  it('pulls a drawing back when the freeze it was in gets shorter', () => {
    const c2 = { ...setFreeze(clip(), 100, 5), items: [item(8)] }
    expect(setFreeze(c2, 100, 2).items[0]!.start).toBe(6)
  })
  it('keeps drawings with their picture when trimmed at either end', () => {
    const c2 = clip({ items: [item(4)] })
    const cut = trim(c2, 50, 249)
    expect(cut.items[0]!.start).toBeCloseTo(2)
    expect(trim(cut, 0, 249).items[0]!.start).toBeCloseTo(4)
    expect(trim(c2, 240, 10).last).toBeGreaterThan(240)
  })
  it('shows a drawing between its start and end', () => {
    expect(ageAt(item(2, 4), 1.9)).toBeNull()
    expect(ageAt(item(2, 4), 3)).toBe(1)
    expect(ageAt(item(2, 4), 4)).toBeNull()
  })
})

const h = [0.01, 0, 0, 0, 0.01, 0, 0, 0, 1]
const tracking: Tracking = {
  from: 10,
  camera: Array.from({ length: 20 }, (_, i) => (i < 15 ? { h, fit: 0.9 } : null)),
  paths: [
    { id: 0, start: 10, colour: [200, 0, 0], points: Array.from({ length: 6 }, (_, i) => ({ at: [i, 0] as Pt, height: 0.05, width: 0.02, seen: true })) },
    { id: 1, start: 16, colour: [200, 0, 0], points: Array.from({ length: 10 }, (_, i) => ({ at: [6 + i, 0] as Pt, height: 0.05, width: 0.02, seen: i !== 3 })) },
  ],
  turf: { colours: [[0.3, 0.5]], within: 0.1 },
}

describe('following', () => {
  const first = { anchors: [{ frame: 12, path: 0, at: [2, 0] as Pt }] }
  it('moves with the player, before and after the drawing was made', () => {
    expect(whereIs(first, tracking, 10).at).toEqual([0, 0])
    expect(whereIs(first, tracking, 15).at).toEqual([5, 0])
  })
  it('fades out when the player is lost, instead of staying on empty grass', () => {
    expect(whereIs(first, tracking, 18).strength).toBeLessThan(1)
    expect(whereIs(first, tracking, 28).strength).toBe(0)
  })
  it('carries on with another path after a correction, leaving earlier frames alone', () => {
    const people = tracking.paths[1]!.points.slice(1, 2).map((p) => ({ at: p.at, path: 1 }))
    const fixed = correct(first, anchorAt(people, 17, [7.5, 0.5]))
    expect(whereIs(fixed, tracking, 14).at).toEqual([4, 0])
    expect(whereIs(fixed, tracking, 20)).toMatchObject({ at: [10, 0], strength: 1 })
  })
  it('shows where someone has been, and never joins two people up', () => {
    expect(trailOf(first, tracking, 14, 3)).toEqual([[1, 0], [2, 0], [3, 0], [4, 0]])
    // It can't start before the player was found.
    expect(trailOf(first, tracking, 12, 50)).toHaveLength(3)
    const other = correct(first, { frame: 17, path: 1, at: [7, 0] })
    expect(trailOf(other, tracking, 20, 50).at(-1)).toEqual([10, 0])
    const far = { ...tracking, paths: tracking.paths.map((p) => (p.id === 1 ? { ...p, points: p.points.map((q) => ({ ...q, at: [q.at[0] + 20, 0] as Pt })) } : p)) }
    expect(trailOf(other, far, 20, 50).every((p) => p[0] >= 20)).toBe(true)
    expect(trailOf({ anchors: [{ frame: 0, path: null, at: [1, 1] }] }, tracking, 14, 10)).toEqual([])
  })
  it('stays on the spot when nobody is near', () => {
    expect(anchorAt([], 5, [30, 30])).toEqual({ frame: 5, path: null, at: [30, 30] })
  })
  it('only knows where the pitch is on frames that were tracked or lined up', () => {
    const c = { tracking, lineups: [{ frame: 200, h }] }
    expect(cameraAt(c, 12)).toEqual(h)
    expect(cameraAt(c, 26)).toBeNull()
    expect(cameraAt(c, 200)).toEqual(h)
    expect(cameraAt(c, 5)).toBeNull()
  })
  it('survives being packed', () => expect(unpack(pack(tracking))).toEqual(tracking))
})

describe('lines', () => {
  it('ends an arrow exactly where it was drawn to', () => {
    const { tip, body } = ribbon([[0, 0], [10, 0]], 0.3, 2)
    expect(tip![0]).toEqual([10, 0])
    expect(Math.max(...body.map((p) => p[0]))).toBeLessThan(8.5)
  })
  it('copes with an arrow too short for its head', () => {
    const { tip } = ribbon([[0, 0], [0.5, 0]], 0.3, 2)
    expect(tip!.flat().every(Number.isFinite)).toBe(true)
  })
  it('tidies a scribble but keeps its ends', () => {
    const t = tidy(Array.from({ length: 50 }, (_, i) => [i / 10, i % 2 ? 0.1 : -0.1] as Pt), 0.5)
    expect(t[0]).toEqual([0, -0.1])
    expect(t.at(-1)).toEqual([4.9, 0.1])
    expect(t.length).toBeLessThan(15)
  })
})

describe('Touchline clip lists', () => {
  it('reads tennis, which has sets instead of minutes', () => {
    const csv = 'Recording,In,Out,Moment,Set,Games,Points,Server,Action,Point to,Won,Highlight,Note\n,10:48:15:00,10:48:40:00,10:48:30:00,2,1–2,,Vale,"Winner, Lindqvist",Lindqvist,Break of serve,,\n'
    expect(readClipList(csv)).toMatchObject({ sport: 'tennis', clips: [{ name: 'Set 2, Winner, Lindqvist, break of serve' }] })
  })
  it('reads cricket, and the two horse sports', () => {
    const row = (head: string, cells: string) => readClipList(`Recording,In,Out,Moment,${head},Highlight,Note\nMain,10:00:00:00,10:00:25:00,10:00:15:00,${cells},,\n`)
    expect(row('Innings,Over,Batter,Bowler,Runs,Action,Score', 'Harbour,2.2,Reyes,Dunne,0,"Wicket, Reyes c Voss b Dunne, 10",15–1')).toMatchObject({ sport: 'cricket', clips: [{ name: 'Harbour, over 2.2, Wicket, Reyes c Voss b Dunne, 10' }] })
    expect(row('Number,Rider,Horse,Action,Movement,Marks,Percentage,Result', '11,Idris Kone,Larkspur,Error of course,,,,')).toMatchObject({ sport: 'dressage', clips: [{ name: 'Idris Kone, Larkspur, Error of course' }] })
    // There is no show jumping arena, because every course is different.
    expect(row('Round,Number,Rider,Horse,Action,Fence,Penalties,Time,Result', 'First round,27,Tomas Reyes,Copper Kettle,Knocked down at fence 7B,7B,4,,')).toMatchObject({ sport: null, clips: [{ name: 'Tomas Reyes, Copper Kettle, Knocked down at fence 7B' }] })
  })
  const csv = '\uFEFFRecording,In,Out,Moment,Minute,Clock,Period,Team,Action,Number,Player,Home score,Away score,Highlight,Note\r\nMain,00:12:05:10,00:12:30:10,00:12:20:10,12,11:42,First half,Harbour,Try,14,"O\'Neill, Sam",5,0,Yes,"Say ""wow"""\r\nMain,,,,14,,First half,Harbour,Yellow card,,,,,,\r\n'
  it('reads the CSV, skipping entries with no place in the video', () => {
    const { clips } = readClipList(csv)
    expect(clips).toEqual([{ recording: 'Main', from: '00:12:05:10', to: '00:12:30:10', name: '12′ Harbour try O\'Neill, Sam', note: 'Say "wow"' }])
  })
  it('reads the JSON', () => {
    const json = JSON.stringify({
      match: { sport: 'rugby', teams: { home: { name: 'Harbour' } } }, video: { fps: 50 },
      log: [
        { event: { type: 'try', team: 'home' }, clip: { use: true }, video: { recording: 'Main', in: '00:00:01:00', out: '00:00:09:00' }, highlight: null },
        { event: { type: 'try', team: 'home' }, clip: { use: false }, video: { recording: 'Main', in: '00:00:01:00', out: '00:00:09:00' }, highlight: null },
      ],
    })
    expect(readClipList(json)).toEqual({ fps: 50, sport: 'union', clips: [{ recording: 'Main', from: '00:00:01:00', to: '00:00:09:00', name: 'Harbour, try', note: '' }] })
  })
  it('says what to do with the wrong file', () => expect(() => readClipList('a,b\n1,2')).toThrow(/Clip list, CSV/))
  it('works out that 50 a second were counted from a frame number of 25 or more', () => {
    const list = (to: string) => ({ fps: null, sport: null, clips: [{ recording: '', name: '', note: '', from: '00:00:01:10', to }] })
    expect(rateOf(list('00:00:02:24'), 25)).toBe(25)
    expect(rateOf(list('00:00:02:25'), 25)).toBe(50)
    expect(rateOf({ ...list('00:00:02:10'), fps: 50 }, 25)).toBe(50)
  })
  it('counts frames in timecodes', () => {
    expect(parseTimecode('01:00:01:05', 25)).toBe(90030)
    expect(parseTimecode('00:00:01:30', 25)).toBeNull()
  })
})

describe('project files', () => {
  const project = { version: 1 as const, name: 'Test', look: { main: '#ffffff', second: '#000000' }, clips: [clip({ tracking, items: [item(1)] })] }
  it('come back the same, with their videos', async () => {
    const back = await fromFile(toFile(project, new Map([['v1', { name: 'a.mp4', blob: new Blob(['one'], { type: 'video/mp4' }) }], ['v2', { name: 'b.mp4', blob: new Blob(['three']) }]])))
    expect(back.project).toEqual(project)
    expect(await back.videos.get('v2')!.text()).toBe('three')
    expect(back.videos.get('v1')!.type).toBe('video/mp4')
  })
  it('refuses something else, or half a file', async () => {
    await expect(fromFile(new Blob(['hello there everyone']))).rejects.toThrow('isn’t a Pundit')
    const whole = toFile(project, new Map([['v1', { name: 'a', blob: new Blob(['x'.repeat(100)]) }]]))
    await expect(fromFile(whole.slice(0, whole.size - 10))).rejects.toThrow('incomplete')
  })
})
