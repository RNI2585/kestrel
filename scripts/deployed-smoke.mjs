import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'

const BASE = process.env.E2E_URL ?? 'https://kestrel.r-nassiridjal.workers.dev'
const SYNC_URL = process.env.E2E_SYNC_URL ?? new URL('/api/billing/state', BASE).toString()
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

const executablePath = CANDIDATES.find((path) => existsSync(path))
if (!executablePath) {
  console.error('No Chromium found. Set CHROME_PATH to run the deployed smoke test.')
  process.exit(2)
}

const stamp = Date.now()
const email = `e2e+${stamp}@example.test`
const password = `Kestrel-e2e-${stamp}-Aa1`
const syncKey = `${stamp.toString(16)}${Math.random().toString(16).slice(2)}`.padEnd(32, '0')

let browser
try {
  browser = await chromium.launch({ executablePath, headless: true })
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(25_000)
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error.message))

  console.log(`1/8 opening ${BASE}`)
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.getByRole('tab', { name: 'Create account' }).click()

  console.log('2/8 creating a local password account')
  await page.getByLabel('Your name').fill('E2E Tester')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm password').fill(password)
  await page.getByRole('checkbox', { name: /I understand this desk/ }).check()
  await page.getByRole('button', { name: 'Create my desk' }).click()
  await page.getByRole('heading', { name: 'Save your recovery code' }).waitFor()
  await page.getByRole('button', { name: 'I saved it — open my desk' }).click()
  await page.getByRole('button', { name: 'Desk', exact: true }).waitFor()
  console.log('3/8 account created and terminal opened')

  console.log('4/8 admin console')
  await openView(page, 'Admin')
  await page.getByRole('heading', { name: 'Admin console' }).waitFor()
  await page.getByRole('heading', { name: 'Current access' }).waitFor()
  await page.getByRole('cell', { name: email }).waitFor()
  assert(
    await page.getByRole('heading', { name: 'OAuth wiring' }).isVisible(),
    'the OAuth wiring section did not render',
  )
  assert(
    await page.getByRole('heading', { name: 'Local accounts' }).isVisible(),
    'the local accounts section did not render',
  )
  console.log('5/8 admin access, local account and OAuth wiring verified')

  console.log('6/8 desk sync endpoint and reconciliation')
  await openView(page, 'Setup')
  await page.getByRole('heading', { name: 'Keep this desk on another device' }).waitFor()
  await page.getByLabel('Sync endpoint').fill(SYNC_URL)
  await page.getByLabel('Sync key').fill(syncKey)
  await page.getByRole('button', { name: 'Test endpoint' }).click()
  await page.locator('.settings__sync-status').waitFor({ timeout: 20_000 })
  const syncStatus = (await page.locator('.settings__sync-status').innerText()).trim()
  assert(
    /Sync endpoint reached; no snapshot is stored yet\./.test(syncStatus),
    `unexpected sync status: ${syncStatus}`,
  )
  await page.getByRole('button', { name: 'Push now' }).click()
  await page.getByText('Snapshot pushed to the sync service.').waitFor({ timeout: 20_000 })
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'Pull now' }).click()
  await page.getByText('Snapshot pulled from the sync service.').waitFor({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Save settings' }).click()
  await page.getByText('Saved sync settings.').waitFor()

  await openView(page, 'Brokers')
  await page.getByRole('heading', { name: 'Broker connections', level: 1 }).waitFor()
  await page.getByRole('heading', { name: 'Costs & reconciliation' }).scrollIntoViewIfNeeded()
  const statement = JSON.stringify([
    {
      id: 'e2e-venue-fill',
      ts: stamp,
      symbol: 'BTC',
      side: 'buy',
      qty: 0.1,
      price: 64000,
      fee: 1.28,
    },
  ])
  await page.getByLabel('Venue statement').fill(statement)
  await page.getByRole('button', { name: 'Reconcile' }).click()
  await page.getByText(/1 line/).waitFor()
  await page.getByText('Not on desk').waitFor()

  await page.getByLabel('Venue statement').fill('{')
  await page.getByRole('button', { name: 'Reconcile' }).click()
  await page.getByText(/That is not JSON/).waitFor()
  console.log('7/8 sync endpoint, sync settings and reconciliation verified')

  console.log('8/8 sign-out, sign-in and mobile layout')
  await openView(page, 'Setup')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('tab', { name: 'Sign in' }).waitFor()
  await page.locator('#login-email').fill(email)
  await page.locator('#login-password').fill(password)
  await page.getByRole('button', { name: 'Open the terminal' }).click()
  await page.getByRole('button', { name: 'Desk', exact: true }).waitFor()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  assert(overflow <= 1, `mobile layout overflows by ${overflow}px`)
  const dockBox = await page.locator('.dock').boundingBox()
  assert(
    dockBox && dockBox.y >= 0 && dockBox.y + dockBox.height <= 845,
    `mobile dock is outside the viewport: ${JSON.stringify(dockBox)}`,
  )
  await page.getByRole('button', { name: 'More', exact: true }).click()
  const moreSheet = page.getByRole('dialog', { name: 'All sections' })
  await moreSheet.waitFor()
  await moreSheet.getByRole('button', { name: /^Setup/ }).click()
  await page.getByRole('heading', { name: 'Settings', level: 1 }).waitFor()
  assert(pageErrors.length === 0, `page errors: ${pageErrors.join(' | ')}`)
  console.log(
    'Deployed smoke passed: signup, admin, desk sync, reconciliation, sign-in, mobile layout',
  )
} finally {
  await browser?.close()
}
