import { expect, test } from '@playwright/test'
import { at, button, colourAt, drag, goTo, isYellow, mode, onPitch, ready, stage, start, tap, tool } from './helpers.ts'

test.beforeEach(({ page }) => start(page))

test('prepared drawings come on one at a time, and clear away', async ({ page }) => {
  await button(page, 'Go to the drawings').click()
  await ready(page)
  const next = button(page, 'Next drawing')
  await next.click()
  await expect(button(page, 'Spotlight').last()).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('n')
  await page.keyboard.press('n')
  await page.keyboard.press('n')
  await expect(button(page, 'All on screen')).toBeDisabled()
  await tool(page, 'Clear')
  await expect(next).toBeEnabled()
})

test('an arrow lies on the pitch, moves with the camera and goes behind players', async ({ page }) => {
  await goTo(page, 155)
  const [a, b] = await onPitch(page, 'football', 155, [[86, 20], [86, 40]])
  const plain = await colourAt(page, (a![0] + b![0]) / 2, (a![1] + b![1]) / 2)
  await drag(page, a!, b!)
  await page.waitForTimeout(600)
  const [mid] = await onPitch(page, 'football', 155, [[86, 24]])
  expect(isYellow(await colourAt(page, ...mid!)), 'drawn on the grass').toBe(true)
  expect(isYellow(plain)).toBe(false)
  // 1.5 seconds later the camera has moved, and the arrow is still in the same place on the pitch.
  await goTo(page, 192)
  const [later] = await onPitch(page, 'football', 192, [[86, 24]])
  expect(Math.hypot(later![0] - mid![0], later![1] - mid![1]), 'the camera moved').toBeGreaterThan(20)
  expect(isYellow(await colourAt(page, ...later!)), 'still there').toBe(true)
  await tool(page, 'Undo')
  expect(isYellow(await colourAt(page, ...later!))).toBe(false)
})

test('a spotlight follows the player it was put on', async ({ page }) => {
  await goTo(page, 100)
  const path = await page.evaluate(async () => {
    const t = await (await fetch('/clips/football.json')).json()
    const p = t.paths.find((q: { start: number; points: number[] }) => q.start === 0 && q.points.length === 1250 && q.points[100 * 5 + 4] && q.points[180 * 5 + 4] && Math.abs(q.points[100 * 5]! - q.points[180 * 5]!) > 6)
    return [100, 180].map((f) => [p.points[f * 5], p.points[f * 5 + 1], p.points[f * 5 + 2]])
  })
  const [from] = await onPitch(page, 'football', 100, [[path[0]![0], path[0]![1]]])
  await tool(page, 'Ring')
  await tap(page, from![0], from![1] - path[0]![2]! * 1920 * 0.5)
  await goTo(page, 180)
  // Just in front of the player's feet, on the near edge of the ring.
  const [edge] = await onPitch(page, 'football', 180, [[path[1]![0]!, path[1]![1]! - 1.1]])
  expect(isYellow(await colourAt(page, ...edge!))).toBe(true)
})

test('every tool draws something, and undo takes each one away', async ({ page }) => {
  await goTo(page, 155)
  const count = page.getByText(/^(This drawing goes|These \d+ drawings go) when/)
  let n = 0
  const drew = async () => expect(count).toContainText(++n === 1 ? 'This drawing' : `These ${n}`)
  const [a, b, c, d] = (await onPitch(page, 'football', 155, [[80, 16], [84, 20], [80, 26], [76, 20]])) as [number, number][] as [[number, number], [number, number], [number, number], [number, number]]
  for (const t of ['Arrow', 'Line', 'Distance']) {
    await tool(page, t)
    await drag(page, a, b)
    await drew()
  }
  for (const t of ['Run', 'Pen']) {
    await tool(page, t)
    await drag(page, a, b, c)
    await drew()
  }
  await tool(page, 'Curve')
  for (const p of [a, b, c, c]) await tap(page, ...p)
  await drew()
  await tool(page, 'Area')
  for (const p of [a, b, c, d, a]) await tap(page, ...p)
  await drew()
  await drag(page, a, c)
  await drew()
  for (const t of ['Offside', 'Spotlight', 'Ring']) {
    await tool(page, t)
    await tap(page, ...b)
    await drew()
  }
  // A trail needs someone to follow.
  const t = await (await page.request.get('/clips/football.json')).json()
  const who = t.paths.find((p: { start: number; points: number[] }) => p.start < 50 && p.points.length > 5 * 155 && p.points[(155 - p.start) * 5]! > 70)
  await tool(page, 'Trail')
  await tap(page, ...(await onPitch(page, 'football', 155, [who.points.slice((155 - who.start) * 5, (155 - who.start) * 5 + 2)]))[0]!)
  await drew()
  await tool(page, 'Link')
  await tap(page, ...a)
  await tap(page, ...c)
  await page.keyboard.press('Enter')
  await drew()
  await tool(page, 'Label')
  await tap(page, ...d)
  await page.getByLabel('Label', { exact: true }).last().fill('Gap here')
  await page.keyboard.press('Enter')
  await drew()
  expect(n).toBe(14)
  for (let i = 0; i < 14; i++) await page.keyboard.press('Control+z')
  await expect(count).toHaveCount(0)
})

test('jog springs back and stepping moves one frame', async ({ page }) => {
  const slider = page.getByRole('slider', { name: 'Position in the clip' })
  await goTo(page, 60)
  await page.keyboard.press('ArrowRight')
  await stage(page).click()
  const jog = page.getByRole('slider', { name: 'Jog' })
  const box = (await jog.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height / 2, { steps: 4 })
  await expect.poll(async () => +(await slider.inputValue())).toBeGreaterThan(66)
  await page.mouse.up()
  await expect(jog).toHaveValue('0')
  const rest = await slider.inputValue()
  await page.waitForTimeout(200)
  expect(await slider.inputValue()).toBe(rest)
  await button(page, 'Back one frame').click()
  await expect(slider).toHaveValue(String(+rest - 1))
})

test('it plays at the right speed', async ({ page }) => {
  await page.keyboard.press('Space')
  const slider = page.getByRole('slider', { name: 'Position in the clip' })
  await expect.poll(async () => +(await slider.inputValue())).toBeGreaterThan(5)
  const [f0, t0] = [+(await slider.inputValue()), Date.now()]
  await page.waitForTimeout(2000)
  const rate = (+(await slider.inputValue()) - f0) / ((Date.now() - t0) / 1000)
  await page.keyboard.press('Space')
  expect(rate).toBeLessThan(27)
  // This also has to pass on slow test machines, where it waits for frames instead of skipping them.
  expect(rate).toBeGreaterThan(8)
})

test('the output window shows the picture and drawings, and none of the controls', async ({ page, context }) => {
  await goTo(page, 155)
  const opening = context.waitForEvent('page')
  await button(page, 'Output window').click()
  const out = await opening
  const same = async () => {
    await page.waitForTimeout(700)
    const read = (p: typeof page, s: string) =>
      p.evaluate((s) => {
        const c = new OffscreenCanvas(48, 27).getContext('2d')!
        c.drawImage(document.querySelector<HTMLCanvasElement>(s)!, 0, 0, 48, 27)
        return [...c.getImageData(0, 0, 48, 27).data]
      }, s)
    const [x, y] = [await read(page, '.stage canvas'), await read(out, 'canvas')]
    return Math.max(...x.map((v, i) => Math.abs(v - y[i]!)))
  }
  expect(await same()).toBeLessThan(4)
  await drag(page, [500, 600], [1000, 700])
  expect(await same()).toBeLessThan(4)
  // Things only the presenter should see.
  await tool(page, 'Spotlight')
  await expect(page.locator('.person').first()).toBeVisible()
  expect(await out.evaluate(() => document.body.innerText.trim() + document.body.children.length)).toBe('1')
  await button(page, 'Close output').click()
  await expect(button(page, 'Output window')).toBeVisible()
})

test('drawings made live can be kept', async ({ page }) => {
  await drag(page, [500, 600], [1000, 700])
  await button(page, 'Keep with this clip').click()
  await mode(page, 'Prepare')
  await expect(page.locator('.items li')).toHaveCount(5)
  expect(await at(page, 0, 0)).toBeTruthy()
})
