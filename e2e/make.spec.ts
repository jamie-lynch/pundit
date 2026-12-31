import { expect, test } from '@playwright/test'
import { button, colourAt, drag, isYellow, mode, onPitch, pick, plainFilePicker, ready, saved, start } from './helpers.ts'

test('the finished video holds its freeze and has the drawings in it', async ({ page }, info) => {
  test.setTimeout(180_000)
  await plainFilePicker(page)
  await start(page)
  await mode(page, 'Prepare')
  // One second: frames 145 to 169, with the freeze at 155.
  await page.getByLabel(/^Starts at/).fill('145')
  await page.getByLabel(/^Ends at/).fill('169')
  await mode(page, 'Make')
  const slider = page.getByRole('slider', { name: 'Position in the clip' })
  await slider.fill('12')
  await page.getByLabel(/^Hold this frame/).fill('2')
  await expect(page.getByText('3.0 seconds')).toBeVisible()
  await slider.fill('50')
  const spot = (await onPitch(page, 'football', 155, [[86, 20]]))[0]!
  await drag(page, ...(await onPitch(page, 'football', 155, [[86, 17], [86, 40]])))
  // Drawn 2 seconds in, and off again half a second later.
  await slider.fill('62')
  await button(page, 'Goes off here').isVisible().catch(() => false)
  const made = (await saved(page)).clips[0].items.at(-1)
  expect(made.start).toBeCloseTo(2, 1)

  const download = page.waitForEvent('download', { timeout: 150_000 })
  await button(page, 'Save as a video').click()
  const file = info.outputPath('made.mp4')
  await (await download).saveAs(file)
  await pick(page, button(page, 'Open your own video'), file)
  await expect(page.getByLabel('Clip name')).toHaveValue('made')
  await ready(page)
  await expect(page.locator('.clock')).toHaveText('0:00.00 / 0:03.00')
  const look = async (n: number) => {
    await slider.fill(String(n))
    await ready(page)
    return isYellow(await colourAt(page, ...spot))
  }
  expect(await look(45), 'before it was drawn').toBe(false)
  expect(await look(59), 'after it was drawn, during the freeze').toBe(true)
})

test('drawing bars can be moved and shortened, by hand and by keyboard', async ({ page }) => {
  await start(page)
  await mode(page, 'Make')
  const bar = page.locator('.bar').first()
  const was = (await saved(page))?.clips[0].items[0] ?? { start: 6.2 }
  const b = (await bar.boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + 10)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 - 40, b.y + 10, { steps: 4 })
  await page.mouse.up()
  const moved = (await saved(page)).clips[0].items[0]
  expect(moved.start).toBeLessThan(was.start - 1)
  expect(moved.end - moved.start).toBeCloseTo(7.5, 1)
  await bar.focus()
  await page.keyboard.press('Shift+ArrowLeft')
  expect((await saved(page)).clips[0].items[0].end).toBeCloseTo(moved.end - 0.2, 2)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect(bar).toHaveAttribute('aria-label', /6\.2 to 13\.7/)
})
