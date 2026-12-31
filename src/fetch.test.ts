import { afterEach, expect, it, vi } from 'vitest'
import { download } from './fetch.ts'

const answers = (...list: (number | 'offline')[]) => {
  const f = vi.fn(async () => {
    const a = list.shift()
    if (a === 'offline') throw new TypeError('Failed to fetch')
    return new Response('hello', { status: a })
  })
  vi.stubGlobal('fetch', f)
  return f
}
afterEach(() => vi.unstubAllGlobals())

it('tries again after a server fault or a dropped connection', async () => {
  const f = answers(502, 'offline', 200)
  expect(await (await download('x', [0, 0])).text()).toBe('hello')
  expect(f).toHaveBeenCalledTimes(3)
})
it('gives up in the end', async () => {
  const f = answers(502, 502, 502, 200)
  await expect(download('x', [0, 0])).rejects.toThrow('502')
  expect(f).toHaveBeenCalledTimes(3)
})
it('doesn’t keep asking for a file that isn’t there', async () => {
  const f = answers(404, 200)
  await expect(download('x', [0, 0])).rejects.toThrow('404')
  expect(f).toHaveBeenCalledTimes(1)
})
