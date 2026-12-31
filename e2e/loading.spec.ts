import { expect, test } from '@playwright/test'
import { button, ready } from './helpers.ts'

test('a brief fault while the demo loads goes unnoticed', async ({ page }) => {
  let faults = 0
  await page.route('**/clips/football.*', (r) => (r.request().url().endsWith('.jpg') || ++faults > 1 ? r.continue() : r.fulfill({ status: 502 })))
  await page.goto('/')
  await ready(page)
  expect(faults).toBeGreaterThan(1)
  await expect(page.locator('.clip')).toHaveCount(4)
})

test('if the demo can’t load, it says so and can be tried again', async ({ page }) => {
  let down = true
  await page.route('**/clips/*.json', (r) => (down ? r.abort() : r.continue()))
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('The demo clips didn’t load', { timeout: 15_000 })
  await expect(button(page, 'Open a video')).toBeVisible()
  down = false
  await button(page, 'Try again').click()
  await ready(page)
  await expect(page.locator('.clip')).toHaveCount(4)
})
