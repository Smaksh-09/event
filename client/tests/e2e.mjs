import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer as createTcpServer } from 'node:net'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import { createServer as createVite } from 'vite'

const require = createRequire(import.meta.url)
const clientRoot = fileURLToPath(new URL('../', import.meta.url))
const cache = fileURLToPath(
  new URL('../../node_modules/.cache/', import.meta.url),
)
const output = join(cache, 'eventra-browser')
const portProbe = createTcpServer().listen(0, '127.0.0.1')
await once(portProbe, 'listening')
const frontendPort = portProbe.address().port
await new Promise((resolve) => portProbe.close(resolve))
const origin = `http://127.0.0.1:${frontendPort}`
const replica = await MongoMemoryReplSet.create({
  binary: { downloadDir: join(cache, 'mongodb-binaries') },
  replSet: { count: 1 },
})
const uri = replica.getUri('eventra_test_browser')
const password = randomBytes(16).toString('hex')
const adminEmail = 'admin@example.test'
const customerEmail = 'customer@example.test'

Object.assign(process.env, {
  MONGODB_URI: uri,
  JWT_SECRET: randomBytes(32).toString('hex'),
  CLIENT_ORIGIN: origin,
  COOKIE_CROSS_SITE: 'false',
  NODE_ENV: 'test',
})
const {
  connectDatabase,
  disconnectDatabase,
} = require('../../server/src/config/database')
let http
let vite
let browser
const errors = []
const apiResponses = []

try {
  http = require('../../server/index').listen(0, '127.0.0.1')
  await once(http, 'listening')
  const api = `http://127.0.0.1:${http.address().port}/api`
  process.env.VITE_API_BASE_URL = api
  const health = await fetch(`${api}/health`)
  assert.equal(health.status, 200)
  const registered = await fetch(`${api}/auth/register`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password, name: 'Test Admin' }),
  })
  assert.equal(registered.status, 201)
  const db = await connectDatabase(uri)
  await db.models.User.updateOne({ email: adminEmail }, { role: 'ADMIN' })

  vite = await createVite({
    root: clientRoot,
    server: { host: '127.0.0.1', port: frontendPort, strictPort: true },
  })
  await vite.listen()
  browser = await chromium.launch(
    process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
      : process.platform === 'win32'
        ? { channel: 'msedge' }
        : {},
  )
  await mkdir(output, { recursive: true })

  function watch(page) {
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (event) => {
      if (
        event.type() === 'error' &&
        !event.text().startsWith('Failed to load resource:')
      )
        errors.push(event.text())
    })
    page.on('response', (response) => {
      if (response.url().startsWith(api))
        apiResponses.push({
          url: new URL(response.url()).pathname,
          status: response.status(),
        })
    })
  }
  async function login(page, email, secret = password) {
    await page.goto(`${origin}/login`)
    await page.getByLabel('Email address').fill(email)
    await page.getByLabel('Password').fill(secret)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  }

  const admin = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  })
  watch(admin)
  await login(admin, adminEmail)
  await admin.getByRole('link', { name: 'Manage events' }).click()
  await admin.getByRole('button', { name: 'New event' }).click()
  const editor = admin.getByRole('dialog')
  await editor.getByRole('button', { name: 'Save event' }).click()
  await editor.getByText('Enter an event name.').waitFor()
  await editor.getByLabel('Event name').fill('Late Night Jazz')
  await editor.getByLabel('Event code').fill('E2E-JAZZ')
  await editor.getByLabel('Venue').fill('Town Hall')
  await editor
    .getByLabel('Start date and time')
    .fill(new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 16))
  await editor.getByLabel('Ticket price (₹)').fill('250')
  await editor.getByLabel('Total seats').fill('10')
  await editor.getByRole('button', { name: 'Save event' }).click()
  await admin.getByText('Event created.').waitFor()
  await admin
    .getByRole('button', { name: 'Add seats to Late Night Jazz' })
    .click()
  await admin.getByLabel('Additional seats').fill('3')
  await admin
    .getByRole('dialog')
    .getByRole('button', { name: 'Add seats', exact: true })
    .click()
  await admin.getByText('13 / 13 available').waitFor()

  const customer = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  })
  watch(customer)
  await customer.goto(`${origin}/events`)
  await customer.waitForURL('**/login')
  await customer.screenshot({ path: join(output, 'sign-in.png') })
  await login(customer, customerEmail, 'incorrect-password')
  await customer
    .getByRole('alert')
    .getByText('Invalid email or password')
    .waitFor()
  await customer.getByRole('link', { name: 'Create an account' }).click()
  await customer.getByLabel('Name', { exact: true }).fill('Test Customer')
  await customer.getByLabel('Email address').fill(customerEmail)
  await customer.getByLabel('Password').fill(password)
  await customer.getByRole('button', { name: 'Create account' }).click()
  await customer.getByRole('heading', { name: 'Late Night Jazz' }).waitFor()
  await customer.reload()
  await customer.getByRole('heading', { name: 'Late Night Jazz' }).waitFor()
  await customer.screenshot({
    path: join(output, 'discovery-desktop.png'),
    fullPage: true,
  })
  await customer.setViewportSize({ width: 390, height: 844 })
  await customer.screenshot({
    path: join(output, 'discovery-mobile.png'),
    fullPage: true,
  })
  assert(
    await customer.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  )
  await customer.getByRole('button', { name: 'Concerts' }).click()
  const search = customer.getByLabel('Search events by name')
  await search.fill('missing event')
  await customer.getByText('No matching events').waitFor()
  await search.fill('Jazz')
  await customer.getByRole('link', { name: /Late Night Jazz/ }).click()
  await customer.getByText('13 tickets available').waitFor()
  await customer.getByLabel('Ticket quantity').fill('20')
  assert(
    await customer
      .getByRole('button', { name: 'Confirm booking' })
      .isDisabled(),
  )
  await customer.getByLabel('Ticket quantity').fill('2')
  await customer.getByRole('button', { name: 'Confirm booking' }).click()
  await customer.getByText('Booking confirmed.', { exact: false }).waitFor()
  await customer.getByText('11 tickets available').waitFor()

  await admin.reload()
  await admin.getByText('11 / 13 available').waitFor()
  assert(
    await admin
      .getByRole('button', { name: 'Delete Late Night Jazz' })
      .isDisabled(),
  )
  await admin.getByRole('button', { name: 'Edit Late Night Jazz' }).click()
  assert.equal(await admin.getByLabel('Venue').getAttribute('readonly'), '')
  await admin.getByLabel('Ticket price (₹)').fill('500')
  await admin.getByRole('button', { name: 'Save event' }).click()
  await admin.getByText('Event updated.').waitFor()

  await customer.getByRole('link', { name: 'My bookings', exact: true }).click()
  await customer.getByText('2 tickets', { exact: false }).waitFor()
  await customer.getByText('₹500', { exact: true }).waitFor()
  await customer.getByRole('button', { name: 'Cancel booking' }).click()
  await customer.getByRole('button', { name: 'Confirm cancellation' }).click()
  await customer.getByText('Cancelled', { exact: true }).waitFor()
  assert.equal(
    await customer.getByRole('button', { name: 'Cancel booking' }).count(),
    0,
  )

  await admin.reload()
  await admin.getByText('13 / 13 available').waitFor()
  await admin.getByRole('button', { name: 'Delete Late Night Jazz' }).click()
  await admin
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete event' })
    .click()
  await admin.getByText('Event deleted.').waitFor()
  await customer.goto(`${origin}/admin/events`)
  await customer
    .getByRole('heading', { name: 'Admin access required' })
    .waitFor()
  await customer.getByRole('button', { name: 'Sign out' }).click()
  await customer.waitForURL('**/login')
  assert.equal(
    (await customer.context().cookies()).some(
      (cookie) => cookie.name === 'eventra_token',
    ),
    false,
  )
  assert.deepEqual(errors, [])
  assert.equal(apiResponses.filter(({ status }) => status >= 500).length, 0)
  for (const path of [
    '/api/auth/register',
    '/api/auth/login',
    '/api/auth/logout',
    '/api/bookings/me',
    '/api/events/search',
  ]) {
    assert(
      apiResponses.some(
        ({ url, status }) => url === path && status >= 200 && status < 300,
      ),
      path,
    )
  }
  console.log(
    'Browser smoke passed: discovery, authentication, booking and cancellation, admin management, mobile layout, API requests, and console checks.',
  )
  console.log(`Screenshots: ${output}`)
} finally {
  await browser?.close()
  await vite?.close()
  if (http) await new Promise((resolve) => http.close(resolve))
  await disconnectDatabase()
  await replica.stop()
}
