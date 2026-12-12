// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import App from './App'

const account = {
  id: 'guest',
  name: 'Asha',
  email: 'asha@example.test',
  role: 'USER',
}
const event = {
  id: 'event-1',
  eventCode: 'JAZZ1',
  name: 'Late Night Jazz',
  venue: 'Town Hall',
  category: 'concert',
  startsAt: '2090-07-21T18:00:00Z',
  availableSeats: 4,
  totalSeats: 10,
  ticketPriceMinor: 25000,
}
const meta = { page: 1, limit: 12, total: 1, totalPages: 1 }
const ok = (data: unknown, pagination: object = {}) =>
  Response.json({ success: true, data, meta: pagination })
const failure = (status: number, code: string, message: string) =>
  Response.json({ success: false, error: { code, message } }, { status })

function open(
  path: string,
  respond: (url: string, init?: RequestInit) => Response,
) {
  const fetcher = vi.fn(async (url: string, init?: RequestInit) =>
    respond(url, init),
  )
  vi.stubGlobal('fetch', fetcher)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return fetcher
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('protects discovery and validates an empty sign-in form', async () => {
  const api = open('/events', () =>
    failure(401, 'UNAUTHORIZED', 'Authentication required'),
  )
  const button = await screen.findByRole('button', { name: 'Sign in' })
  await userEvent.click(button)
  expect(await screen.findByText('Enter a valid email address.')).toBeTruthy()
  expect(
    api.mock.calls.every(([, options]) => options?.method !== 'POST'),
  ).toBe(true)
})

it('renders discovery and sends category filters to the API', async () => {
  const api = open('/events', (url) =>
    url.endsWith('/auth/me') ? ok(account) : ok([event], meta),
  )
  expect(
    await screen.findByRole('heading', { name: 'Late Night Jazz' }),
  ).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Concerts' }))
  expect(
    api.mock.calls.some(
      ([url]) =>
        url.includes('/events/search?') && url.includes('category=concert'),
    ),
  ).toBe(true)
})

it('blocks customer access to admin routes', async () => {
  const api = open('/admin/events', () => ok(account))
  expect(
    await screen.findByRole('heading', { name: 'Admin access required' }),
  ).toBeTruthy()
  expect(api.mock.calls.every(([url]) => url.endsWith('/auth/me'))).toBe(true)
})

it.each(['/login', '/admin'])(
  'takes an admin from %s to event management after sign-in',
  async (path) => {
    let signedIn = false
    const admin = { ...account, role: 'ADMIN' }
    const api = open(path, (url) => {
      if (url.endsWith('/auth/login')) {
        signedIn = true
        return ok(admin)
      }
      if (url.endsWith('/auth/me')) {
        return signedIn
          ? ok(admin)
          : failure(401, 'UNAUTHORIZED', 'Authentication required')
      }
      return ok([event], meta)
    })

    const submit = await screen.findByRole('button', { name: 'Sign in' })
    await userEvent.type(screen.getByLabelText('Email address'), account.email)
    await userEvent.type(screen.getByLabelText('Password'), 'valid-password')
    await userEvent.click(submit)

    expect(
      await screen.findByRole('heading', { name: 'Manage events' }),
    ).toBeTruthy()
    expect(api.mock.calls.some(([url]) => url.includes('/admin/events?'))).toBe(
      true,
    )
  },
)

it('disables booking when an event is sold out', async () => {
  open('/events/event-1', (url) =>
    url.endsWith('/auth/me')
      ? ok(account)
      : ok({ ...event, availableSeats: 0 }),
  )
  const button = await screen.findByRole('button', { name: 'Sold out' })
  expect(button.hasAttribute('disabled')).toBe(true)
})

it('validates registration and shows rejected credentials', async () => {
  const api = open('/register', (_, options) =>
    options?.method === 'POST'
      ? failure(409, 'EMAIL_EXISTS', 'Email is already registered')
      : failure(401, 'UNAUTHORIZED', 'Authentication required'),
  )
  const submit = await screen.findByRole('button', { name: 'Create account' })
  await userEvent.click(submit)
  expect(await screen.findByText('Enter your name.')).toBeTruthy()
  await userEvent.type(screen.getByLabelText('Name'), 'Asha')
  await userEvent.type(screen.getByLabelText('Email address'), account.email)
  await userEvent.type(screen.getByLabelText('Password'), 'long-password')
  await userEvent.click(submit)
  expect(await screen.findByText('Email is already registered')).toBeTruthy()
  expect(api.mock.calls.some(([url]) => url.endsWith('/auth/register'))).toBe(
    true,
  )
})

it('refreshes availability after a ticket conflict and disables further booking', async () => {
  let availableSeats = event.availableSeats
  open('/events/event-1', (url, options) => {
    if (url.endsWith('/auth/me')) return ok(account)
    if (options?.method === 'POST') {
      availableSeats = 0
      return failure(409, 'INSUFFICIENT_SEATS', 'Not enough tickets available')
    }
    return ok({ ...event, availableSeats })
  })
  await userEvent.click(
    await screen.findByRole('button', { name: 'Confirm booking' }),
  )
  expect(await screen.findByText(/Not enough tickets available/)).toBeTruthy()
  expect(
    (await screen.findByRole('button', { name: 'Sold out' })).hasAttribute(
      'disabled',
    ),
  ).toBe(true)
})

it('disables booking after an event starts', async () => {
  open('/events/event-1', (url) =>
    url.endsWith('/auth/me')
      ? ok(account)
      : ok({ ...event, startsAt: '2000-01-01T00:00:00Z' }),
  )
  expect(
    (await screen.findByRole('button', { name: 'Event started' })).hasAttribute(
      'disabled',
    ),
  ).toBe(true)
})

it('shows an empty catalogue and allows retry after a server failure', async () => {
  let attempts = 0
  open('/events', (url) => {
    if (url.endsWith('/auth/me')) return ok(account)
    if (attempts++ === 0)
      return failure(503, 'DATABASE_UNAVAILABLE', 'MongoDB is unavailable')
    return ok([], { ...meta, total: 0, totalPages: 0 })
  })
  expect(
    await screen.findByRole('heading', { name: 'Couldn’t load this page' }),
  ).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(
    await screen.findByRole('heading', { name: 'No upcoming events' }),
  ).toBeTruthy()
})
