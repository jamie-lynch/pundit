/** Reads the clip list that Touchline exports, as CSV or JSON. */
import type { SportId } from './pitch/sports.ts'

export interface Wanted {
  recording: string
  /** Timecodes, HH:MM:SS:FF. */
  from: string
  to: string
  name: string
  note: string
}
export interface ClipList {
  clips: Wanted[]
  /** Frame rate its timecodes count in, when the file says. */
  fps: number | null
  sport: SportId | null
}

/** Splits CSV, allowing quoted cells with commas and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  const s = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (s[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',') {
      rows.at(-1)!.push(cell)
      cell = ''
    } else if (c === '\n') {
      rows.at(-1)!.push(cell.replace(/\r$/, ''))
      cell = ''
      rows.push([])
    } else cell += c
  }
  rows.at(-1)!.push(cell)
  return rows.filter((r) => r.some((c) => c.trim()))
}

export function parseTimecode(text: string, fps: number): number | null {
  const m = /^(\d+):([0-5]\d):([0-5]\d)[:;.](\d+)$/.exec(text.trim())
  if (!m) return null
  const [h, min, s, f] = m.slice(1).map(Number) as [number, number, number, number]
  const whole = Math.round(fps)
  return f < whole ? ((h * 60 + min) * 60 + s) * whole + f : null
}

/** Touchline counts 25 or 50 frames a second. The CSV doesn't say which, but a frame number of 25 or more settles it. */
export function rateOf(list: ClipList, recording: number): number {
  if (list.fps) return list.fps
  const over = list.clips.some((c) => [c.from, c.to].some((t) => Number(/\d+$/.exec(t.trim())?.[0]) >= 25))
  return over || recording > 40 ? 50 : 25
}

const sportNames: Record<string, SportId> = { football: 'football', rugby: 'union', league: 'league', hockey: 'hockey', basketball: 'basketball', tennis: 'tennis', cricket: 'cricket', dressage: 'dressage' }

export function readClipList(text: string): ClipList {
  const wrong = new Error('This isn’t a Touchline clip list. In Touchline, open the match’s Review page and choose “Clip list, CSV”.')
  if (text.trimStart().startsWith('{')) {
    let data: { match?: { sport?: string; teams?: Record<string, { name?: string }> }; video?: { fps?: number }; log?: unknown[] }
    try {
      data = JSON.parse(text)
    } catch {
      throw wrong
    }
    if (!Array.isArray(data.log)) throw wrong
    type Row = { what?: string; event: { type: string; team?: string; player?: number }; clip?: { use?: boolean } | null; video?: { recording?: string; in?: string | null; out?: string | null } | null; score?: { home: number; away: number } | null; highlight?: string | null }
    const clips = (data.log as Row[]).flatMap((r) => {
      if (!r.clip?.use || !r.video?.in || !r.video.out) return []
      const team = r.event.team ? (data.match?.teams?.[r.event.team]?.name ?? '') : ''
      const what = r.event.type.replace(/([A-Z])/g, ' $1').toLowerCase()
      return [{ recording: r.video.recording ?? '', from: r.video.in, to: r.video.out, name: tidy(r.what ?? [team, what].filter(Boolean).join(', ')), note: r.highlight ?? '' }]
    })
    return { clips, fps: data.video?.fps ?? null, sport: sportNames[data.match?.sport ?? ''] ?? null }
  }
  const [head, ...rows] = parseCsv(text)
  const at = (name: string) => head?.indexOf(name) ?? -1
  if (at('In') < 0 || at('Out') < 0 || at('Action') < 0) throw wrong
  // Each of these has a column that no other sport does.
  const [tennis, cricket, dressage, riding] = ['Server', 'Over', 'Movement', 'Horse'].map((name) => at(name) >= 0)
  const clips = rows.flatMap((r) => {
    const get = (name: string) => r[at(name)]?.trim() ?? ''
    if (!get('In') || !get('Out')) return []
    const who = get('Player') || (get('Number') && `number ${get('Number')}`)
    const minute = get('Minute')
    return [{
      recording: get('Recording'),
      from: get('In'),
      to: get('Out'),
      name: tennis ? list(get('Set') && `Set ${get('Set')}`, get('Action'), get('Won').toLowerCase())
        : cricket ? list(get('Innings'), get('Over') && `over ${get('Over')}`, get('Action'))
        : riding ? list(get('Rider'), get('Horse'), get('Action'))
        : tidy([minute && `${minute.replace(/['’]$/, '')}′`, [get('Team'), get('Action').toLowerCase()].filter(Boolean).join(' '), who].filter(Boolean).join(' ')),
      note: get('Note'),
    }]
  })
  return { clips, fps: null, sport: tennis ? 'tennis' : cricket ? 'cricket' : dressage ? 'dressage' : null }
}
const list = (...parts: string[]) => tidy(parts.filter(Boolean).join(', '))
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase())
