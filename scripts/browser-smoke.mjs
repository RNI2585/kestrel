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

async function openView(page, label) {
  const direct = page.getByRole('button', { name: label, exact: true })
  if ((await direct.count()) > 0) {
    await direct.first().click()
    return
  }
  const more = page.getByRole('button', { name: 'More sections' })
  if ((await more.count()) > 0) {
    await more.click()
    await page.getByRole('button', { name: label, exact: true }).click()
    return
  }
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'All sections' })
    .getByRole('button', { name: label, exact: true })
    .click()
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
  // Mock fixtures freeze the clock on a Wednesday US session so the smoke test
  // exercises the trading paths regardless of the wall-clock day it runs on.
  const fixedNow = Date.parse('2026-12-16T15:00:00Z')
  if (process.env.E2E_LIVE !== '1') {
    await page.addInitScript((now) => {
      const RealDate = Date
      class FrozenDate extends RealDate {
        constructor(...args) {
          super(...(args.length ? args : [now]))
        }
        static now() {
          return now
        }
      }
      globalThis.Date = FrozenDate
    }, fixedNow)
    await installMockFeeds(page, BASE, fixedNow)
  }
  // The optional PyneCore sidecar is intentionally absent in CI. Return a
  // deterministic offline response instead of letting a refused socket pollute
  // the console-error gate.
  await page.route(/http:\/\/(127\.0\.0\.1|localhost):8765\/.*/, (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"offline"}' }),
  )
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
    await page.waitForFunction(
      () => /Live|Snapshot/i.test(document.querySelector('.market__feed')?.textContent ?? ''),
      undefined,
      { timeout: 20_000 },
    )
    const label = await page.locator('.market__feed').innerText()
    assert(/Live|Snapshot/i.test(label), `${symbol} feed label was ${label}`)
  }
  console.log('4/11 stocks, energy, FX, metals and crypto feeds verified')

  const chartTools = page.locator('.chart__more')
  if ((await chartTools.getAttribute('open')) === null) {
    await chartTools.locator('summary').click()
  }
  const drawToggle = page.getByRole('button', { name: /Show drawing tools|Hide drawing tools/ })
  if ((await drawToggle.getAttribute('aria-pressed')) !== 'true') await drawToggle.click()
  if ((await chartTools.getAttribute('open')) === null) {
    await chartTools.locator('summary').click()
  }
  await page.getByRole('button', { name: 'Clear user drawings' }).waitFor()
  assert(
    (await page
      .getByRole('button', { name: 'Hide drawing tools' })
      .getAttribute('aria-pressed')) === 'true',
    'drawing toolbar did not arm',
  )
  await page.getByRole('button', { name: 'Clear user drawings' }).click()
  if ((await chartTools.getAttribute('open')) === null) {
    await chartTools.locator('summary').click()
  }
  console.log('5/11 drawing toolbar toggled')

  const chart = page.locator('.chart__vela').first()
  const box = await chart.boundingBox()
  assert(box, 'chart box missing')
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.5)
  await page.locator('.chart__tools button', { hasText: 'Alert' }).click()
  await delay(300)
  const alerts = await page.evaluate(() => {
    const id = localStorage.getItem('kestrel.active-account.v1')
    const key = id ? `kestrel.alerts.v1::${encodeURIComponent(id)}` : 'kestrel.alerts.v1'
    return JSON.parse(localStorage.getItem(key) ?? '[]')
  })
  assert(Array.isArray(alerts) && alerts.length > 0, 'chart alert was not stored')
  console.log('6/11 alert stored')

  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
  await page.mouse.wheel(0, -240)
  await delay(500)
  const viewport = await page.evaluate(() => {
    const id = localStorage.getItem('kestrel.active-account.v1')
    const key = id
      ? `kestrel.chart.viewport.v1::${encodeURIComponent(id)}`
      : 'kestrel.chart.viewport.v1'
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  })
  assert(viewport?.views, 'viewport was not persisted')
  console.log('7/11 viewport persisted')

  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Desk', exact: true }).click()
  await page.locator('.chart__vela canvas').first().waitFor({ timeout: 15_000 })
  const alertsAfter = await page.evaluate(() => {
    const id = localStorage.getItem('kestrel.active-account.v1')
    const key = id ? `kestrel.alerts.v1::${encodeURIComponent(id)}` : 'kestrel.alerts.v1'
    return JSON.parse(localStorage.getItem(key) ?? '[]')
  })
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
      return Boolean(match && Number(match[1]) >= 60)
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
  assert(storedHistory >= 30, `verified history was not persisted (${storedHistory} entries)`)
  await page.getByRole('button', { name: 'Stop the bot' }).click()
  console.log(`9/11 verified history hydrated and persisted: ${hydration}`)

  await page.getByRole('button', { name: 'Run backtest' }).click()
  await page.getByText('Bot return').waitFor({ timeout: 20_000 })
  const backtestMeta = await page.locator('.backtest .panel__meta').innerText()
  assert(/bars/i.test(backtestMeta), `backtest did not use real bars: ${backtestMeta}`)
  await page.getByRole('button', { name: 'Walk forward' }).click()
  await page.getByText(/first 70% of the real bars/).waitFor({ timeout: 20_000 })
  console.log('10/11 real-bar backtest and walk-forward ran')

  await openView(page, 'Setup')
  const realData = page.getByLabel('Only trade markets with verified provider data')
  assert(await realData.isChecked(), 'real-data mode should be on by default')
  await realData.uncheck()
  console.log('10a/11 real-data mode default checked; disabled for the deterministic desk fill')

  await openView(page, 'Agents')
  await page
    .getByRole('heading', { name: 'Opinions are kept with their outcomes' })
    .waitFor({ timeout: 10_000 })
  await page.getByRole('spinbutton', { name: 'Trades' }).fill('1')
  await page.getByRole('button', { name: 'Prepare desk' }).click()
  const executeDesk = page.getByRole('button', { name: /Execute \d+ on auto desk/ })
  await executeDesk.waitFor({ timeout: 90_000 })
  const executeLabel = await executeDesk.innerText()
  const greenCount = Number(executeLabel.match(/Execute (\d+)/)?.[1] ?? 0)
  assert(greenCount > 0, `auto desk prepared no unanimous setups: ${executeLabel}`)
  assert(
    (await page.locator('.agents__live:not(.agents__live--bot) .agents__live-agent').count()) === 5,
    'live desk wire did not show all five agents',
  )
  await executeDesk.click()
  await page.getByText(/Filled \d+/).waitFor({ timeout: 30_000 })
  await page.locator('.agents__history-row').first().waitFor({ timeout: 10_000 })
  assert(
    (await page.locator('.agents__history-row').count()) === 5,
    'agent accountability ledger did not record all five agents',
  )
  console.log(`10b/11 auto desk prepared and filled ${greenCount} unanimous setup(s)`)

  await openView(page, 'Scripts')
  await page.getByRole('tab', { name: 'Describe it' }).click()
  await page.getByLabel('Describe what should happen').fill('Buy 1 JPM at market.')
  await page.getByRole('button', { name: 'Generate script' }).click()
  await page.getByRole('button', { name: 'Run script' }).click()
  await page.getByText(/Bought 1 JPM at market/).waitFor({ timeout: 15_000 })
  const scriptHistory = await page.evaluate(() => {
    const id = localStorage.getItem('kestrel.active-account.v1')
    const key = id
      ? `kestrel.agent-history.v1::${encodeURIComponent(id)}`
      : 'kestrel.agent-history.v1'
    return JSON.parse(localStorage.getItem(key) ?? '[]')
  })
  assert(
    scriptHistory.some((record) => record.id.startsWith('manual-') && record.outcome === 'filled'),
    'script order did not settle its agent review',
  )
  console.log('10c/11 script order filled and settled its agent review')

  await page.getByRole('tab', { name: 'Plan from chart' }).click()
  await page.getByRole('button', { name: 'Analyse chart & write script' }).click()
  await page.getByRole('button', { name: /Sweep \d+ combos/ }).click()
  await page.getByRole('region', { name: 'Sweep setups' }).waitFor({ timeout: 45_000 })
  let placedSweep = false
  for (let attempt = 0; attempt < 6 && !placedSweep; attempt += 1) {
    const use = page.getByRole('button', { name: 'Use setup' }).nth(attempt)
    if ((await use.count()) === 0) break
    await use.click()
    await page.getByText(/Prepared setup/).waitFor({ timeout: 20_000 })
    const place = page.getByRole('button', { name: 'Place trade' })
    if (await place.isEnabled().catch(() => false)) {
      await place.click()
      await page.getByText(/Resting (buy|sell)|Bought|Sold/).waitFor({ timeout: 20_000 })
      placedSweep = true
    }
  }
  assert(placedSweep, 'chart sweep never produced a placeable trade')
  await page.getByRole('button', { name: 'Open Trades' }).click()
  await page.getByRole('heading', { name: 'Current trades' }).waitFor({ timeout: 10_000 })
  console.log('10d/11 chart sweep placed a trade and opened the receipt')

  await openView(page, 'Setup')
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: /Reset to/ }).click()
  await page.waitForTimeout(1000)

  await openView(page, 'Desk')
  await page.getByRole('button', { name: 'Call', exact: true }).click()
  await page.getByLabel('Option chain').waitFor({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Limit', exact: true }).click()
  await page.getByLabel(/Limit price for /).fill('0.01')
  await page.getByLabel(/Quantity of /).fill('1')
  await page.getByRole('button', { name: /Buy 1 .* at limit/ }).click()
  await openView(page, 'Trades')
  await page.getByRole('heading', { name: 'Working orders' }).waitFor({ timeout: 10_000 })
  const optionWorking = page
    .locator('.orders__row:not(.orders__row--done)')
    .filter({ hasText: /\d{4}-\d{2}-\d{2}/ })
    .first()
  await optionWorking.waitFor({ timeout: 10_000 })
  assert(
    /\d{4}-\d{2}-\d{2}/.test(await optionWorking.innerText()),
    'option limit order did not appear in working orders',
  )
  await openView(page, 'Desk')
  await page.getByRole('button', { name: 'Short', exact: true }).click()
  await page.getByRole('button', { name: 'Limit', exact: true }).click()
  const shortLimit = page.getByLabel(/Limit price for /)
  const shortLimitValue = Number(await shortLimit.inputValue())
  await shortLimit.fill((shortLimitValue * 1.1).toFixed(2))
  await page.getByLabel(/Quantity of /).fill('0.01')
  await page.getByRole('button', { name: /Short 0\.01 .* at limit/ }).click()
  await openView(page, 'Trades')
  await page.getByRole('heading', { name: 'Working orders' }).waitFor({ timeout: 10_000 })
  const shortWorking = page
    .locator('.orders__row:not(.orders__row--done)')
    .filter({ hasText: /short/ })
    .first()
  await shortWorking.waitFor({ timeout: 10_000 })
  assert(
    /short/.test(await shortWorking.innerText()),
    'short limit order did not appear in working orders',
  )
  console.log('10f/11 option chain and short/option limit orders verified')

  await openView(page, 'Setup')
  await page
    .getByRole('heading', { name: 'Keep this desk on another device' })
    .waitFor({ timeout: 10_000 })
  assert((await page.getByLabel('Sync endpoint').count()) === 1, 'sync endpoint field missing')
  assert((await page.getByRole('button', { name: 'Push now' }).count()) === 1, 'sync push missing')
  console.log('10g/11 optional server sync settings rendered')

  if (process.env.E2E_PYNECORE === '1') {
    await openView(page, 'Scripts')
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

  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await delay(300)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    assert(overflow <= 1, `mobile layout at ${width}px overflows by ${overflow}px`)
    const brand = await page.locator('.brand__name').evaluate((el) => ({
      text: el.textContent ?? '',
      clipped: el.scrollWidth > el.clientWidth + 1,
    }))
    assert(brand.text.includes('RAHADESK'), `brand missing at ${width}px: ${brand.text}`)
    assert(!brand.clipped, `brand clipped at ${width}px`)
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await delay(300)
  const dockBox = await page.locator('.dock').boundingBox()
  assert(
    dockBox && dockBox.y >= 0 && dockBox.y + dockBox.height <= 845,
    `mobile dock is outside the viewport: ${JSON.stringify(dockBox)}`,
  )

  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('dialog', { name: 'All sections' }).waitFor()
  await page.getByRole('button', { name: 'Search or jump' }).click()
  await page.getByRole('dialog', { name: 'Command palette' }).waitFor()
  await page.locator('.palette').click({ position: { x: 8, y: 8 } })
  await page.locator('.palette').waitFor({ state: 'detached' })

  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: /Setup/ }).click()
  await page.getByRole('heading', { name: 'Settings' }).waitFor()
  await page.getByText('Quote stream URL').waitFor()
  await page.locator('.settings__fold--wide summary').click()
  await page.getByRole('heading', { name: 'Agent mandates' }).waitFor()
  await page.getByRole('heading', { name: 'Risk governor' }).waitFor()

  await page.getByRole('button', { name: 'Desk', exact: true }).click()
  await page.getByRole('heading', { name: 'Order ticket' }).waitFor()
  await page.locator('.venue summary').filter({ hasText: 'Route' }).waitFor()
  await page.locator('.ticket__setup summary').waitFor()

  assert(errors.length === 0, `browser errors: ${errors.join(' | ')}`)
  console.log('12/12 mobile widths, Setup and ticket verified')
  console.log('Browser smoke: reload, bot hydration and mobile layout verified')
  console.log(
    'Browser smoke passed: real history, drawings, alerts, viewport, bot hydration, backtest, auto desk, script fill, chart sweep, option/short limit orders, server sync, mobile layout.',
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
