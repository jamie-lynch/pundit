/** Takes the pictures for the guide from the built app: npm run build, then npm run preview, then this. */
import { chromium } from '@playwright/test'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
await page.addInitScript(() => localStorage.setItem('pundit-toured', 'yes'))
await page.goto('http://localhost:4173/')
const ready = () => page.waitForSelector('canvas[data-ready=true]')
const press = (name: string | RegExp) => page.getByRole('button', { name }).click()
const shoot = async (name: string) => {
  await page.mouse.move(0, 0)
  await page.waitForTimeout(800)
  await page.screenshot({ path: `guide/${name}.jpg`, quality: 78, type: 'jpeg' })
}
await ready()
await press('Go to the drawings')
for (let i = 0; i < 4; i++) await page.keyboard.press('n')
await shoot('present')
await press('Prepare')
await ready()
await press('Correct it here')
await page.getByText('Snapped to the lines it found.').waitFor()
await shoot('line-up')
await press('Cancel')
await press('Make a clip')
await page.getByRole('slider', { name: 'Position in the clip' }).fill('250')
await ready()
await shoot('make')
await browser.close()
