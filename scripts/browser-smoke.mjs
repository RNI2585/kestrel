import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { installMockFeeds } from './e2e-feeds.mjs'

const PORT = Number(process.env.E2E_PORT ?? 4180)
async function pickChart(page, symbol) {
  const picker = page.locator('.chartcontrols .chartpick')
  await picker.locator('.chartpick__button').click()
  await picker.getByLabel('Search chart instruments').fill(symbol)
  await picker.locator('.chartpick__option').filter({ hasText: symbol }).first().click()
}

const BASE = process.env.E2E_URL ?? `http://127.0.0.1:${PORT}`
const CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].filter(Boolean)

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function waitForServer(url, ms = 30_000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // preview is still starting
    }
    await delay(250)
  }
  throw new Error(`Preview did not start at ${url}`)
}

const executablePath = CANDIDATES.find((path) => existsSync(path))
if (!executablePath) {
  console.error('No Chromium found. Set CHROME_PATH to run the browser smoke test.')
  process.exit(2)
}

const server = process.env.E2E_URL
  ? null
  : spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(PORT)],
      { stdio: ['ignore', 'pipe', 'pipe'], detached: true },
    )
server?.stdout.on('data', (chunk) => process.stdout.write(`[preview] ${chunk}`))
server?.stderr.on('data', (chunk) => process.stderr.write(`[preview] ${chunk}`))

let browser
try {
  await waitForServer(BASE)
  browser = await chromium.launch({ executablePath, headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(12_000)
  if (process.env.E2E_LIVE !== '1') await installMockFeeds(page)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    // Public feeds can return 429 under repeated test runs; the app falls back
    // or reports the failure in its own UI. Only app-level errors fail the smoke test.
    if (
      message.type() === 'error' &&
      !/Failed to load resource.*\b(429|5\d\d)\b/.test(message.text())
    ) {
      errors.push(message.text())
    }
  })

  console.log('1/11 opening app')
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  const guest = page.getByRole('button', { name: 'Continue as guest' })
  if (await guest.isVisible().catch(() => false)) await guest.click()
  await page.getByRole('button', { name: 'Desk', exact: true }).click()
  await page.locator('.market__price').waitFor({ timeout: 15_000 })
  await page.locator('.chart__vela canvas').first().waitFor({ timeout: 15_000 })
  console.log('2/11 chart rendered')
  assert(
    (await page.locator('.market__price').innerText()).trim().length > 0,
    'price did not render',
  )

  await pickChart(page, 'JPM')
  await page.waitForFunction(
    () => document.querySelector('.market__history')?.textContent?.includes('Yahoo'),
    undefined,
    { timeout: 20_000 },
  )
  const historyLabel = await page.locator('.market__history').innerText()
  assert(/Yahoo/i.test(historyLabel), `expected Yahoo history, got ${historyLabel}`)
  const feedLabel = await page.locator('.market__feed').innerText()
  assert(/Snapshot/i.test(feedLabel), `expected a Yahoo snapshot label, got ${feedLabel}`)
  console.log('3/11 NYSE quote and Yahoo intraday history verified')

  for (const [symbol, source] of [
    ['WTI', 'Yahoo'],
    ['EURUSD', 'Yahoo'],
    ['XAU', 'Yahoo'],
    ['BTC', 'Coinbase'],
  ]) {
    await pickChart(page, symbol)
    await page.waitForFunction(
      (expected) => document.querySelector('.market__history')?.textContent?.includes(expected),
      source,
      { timeout: 20_000 },
    )
    const label = await page.locator('.market__feed').innerText()
    assert(/Live|Snapshot/i.test(label), `${symbol} feed label was ${label}`)
  }
  console.log('4/11 stocks, energy, FX, metals and crypto feeds verified')

  const drawToggle = page.getByRole('button', { name: /Show drawing tools|Hide drawing tools/ })
  if ((await drawToggle.getAttribute('aria-pressed')) !== 'true') await drawToggle.click()
  await page.getByRole('button', { name: 'Clear user drawings' }).waitFor()
  assert(
    (await page
      .getByRole('button', { name: 'Hide drawing tools' })
      .getAttribute('aria-pressed')) === 'true',
    'drawing toolbar did not arm',
  )
  await page.getByRole('button', { name: 'Clear user drawings' }).click()
  console.log('5/11 drawing toolbar toggled')

  const chart = page.locator('.chart__vela').first()
  const box = await chart.boundingBox()
  assert(box, 'chart box missing')
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.5)
  await page.locator('.chart__tools button', { hasText: 'Alert' }).click()
  await delay(300)
  const alerts = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('kestrel.alerts.v1') ?? '[]'),
  )
  assert(Array.isArray(alerts) && alerts.length > 0, 'chart alert was not stored')
  console.log('6/11 alert stored')

  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
  await page.mouse.wheel(0, -240)
  await delay(500)
  const viewport = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('kestrel.chart.viewport.v1') ?? 'null'),
  )
  assert(viewport?.views, 'viewport was not persisted')
  console.log('7/11 viewport persisted')

  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Desk', exact: true }).click()
  await page.locator('.chart__vela canvas').first().waitFor({ timeout: 15_000 })
  const alertsAfter = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('kestrel.alerts.v1') ?? '[]'),
  )
  assert(alertsAfter.length > 0, 'alert did not survive reload')

  console.log('8/11 starting the bot for verified-history hydration')
  await page.getByRole('button', { name: /Test lab/ }).click()
  await page.getByRole('button', { name: 'Start the bot' }).click()
  await page.waitForFunction(
    () => /Loading verified history|Verified history/.test(document.body.textContent ?? ''),
    undefined,
    { timeout: 20_000 },
  )
  await page.waitForFunction(
    () => {
      const match = (document.body.textContent ?? '').match(
        /(?:Loading verified history|Verified history) (\d+)\/(\d+) markets/,
      )
      return Boolean(match && Number(match[1]) >= 20)
    },
    undefined,
    { timeout: 90_000 },
  )
  const hydration = await page
    .locator('.hint')
    .filter({ hasText: 'Verified history' })
    .first()
    .innerText()
  const storedHistory = await page.evaluate(() => {
    const raw = localStorage.getItem('kestrel.verifiedHistory.v1')
    if (!raw) return 0
    try {
      return Object.keys(JSON.parse(raw).entries ?? {}).length
    } catch {
      return 0
    }
  })
  assert(storedHistory >= 20, `verified history was not persisted (${storedHistory} entries)`)
  await page.getByRole('button', { name: 'Stop the bot' }).click()
  console.log(`9/11 verified history hydrated and persisted: ${hydration}`)

  await page.getByRole('button', { name: 'Run backtest' }).click()
  await page.getByText('Bot return').waitFor({ timeout: 20_000 })
  const backtestMeta = await page.locator('.backtest .panel__meta').innerText()
  assert(/bars/i.test(backtestMeta), `backtest did not use real bars: ${backtestMeta}`)
  await page.getByRole('button', { name: 'Walk forward' }).click()
  await page.getByText(/first 70% of the real bars/).waitFor({ timeout: 20_000 })
  console.log('10/11 real-bar backtest and walk-forward ran')

  if (process.env.E2E_PYNECORE === '1') {
    await page.getByRole('button', { name: /Scripts/ }).click()
    await page.getByRole('heading', { name: 'PyneCore strategy lab' }).waitFor()
    await page.getByText('Sidecar ready').waitFor({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Run in PyneCore' }).click()
    await page.locator('.pynecore__stats').waitFor({ timeout: 45_000 })
    const metrics = await page.locator('.pynecore__stats').innerText()
    assert(/Trades/.test(metrics) && /Net/.test(metrics), 'PyneCore metrics did not render')
    console.log('11/11 PyneCore sidecar ran a strategy')
  } else {
    console.log('11/11 PyneCore sidecar check skipped (set E2E_PYNECORE=1)')
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await delay(300)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  assert(overflow <= 1, `mobile layout overflows by ${overflow}px`)

  assert(errors.length === 0, `browser errors: ${errors.join(' | ')}`)
  console.log('Browser smoke: reload, bot hydration and mobile layout verified')
  console.log(
    'Browser smoke passed: real history, drawings, alerts, viewport, bot hydration, backtest, mobile layout.',
  )
} finally {
  await browser?.close()
  if (server) {
    try {
      process.kill(-server.pid, 'SIGTERM')
    } catch {
      server.kill('SIGTERM')
    }
  }
}
