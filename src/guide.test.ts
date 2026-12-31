import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { MOST_TRACKED, FIRST_CUT } from './limits.ts'
import { shortcuts, tools } from './ui/keys.ts'

const guide = readFileSync('guide/index.html', 'utf8')
const rows = [...guide.matchAll(/<tr><th scope="row">(.*?)<\/th><td>(.*?)<\/td>/g)].map((m) => [m[1]!, m[2]!])

it('the guide explains every tool, in order', () => {
  expect(rows.slice(0, tools.length).map((r) => r[0])).toEqual(tools.map((t) => t.name))
})
it('the guide lists the same shortcuts as the app', () => expect(rows.slice(tools.length)).toEqual(shortcuts))
it('the guide gives the real limits', () => {
  expect(guide).toContain(`up to ${MOST_TRACKED} seconds`)
  expect(guide).toContain(`longer than ${FIRST_CUT * 1.5} seconds starts as a ${FIRST_CUT}-second clip`)
})
