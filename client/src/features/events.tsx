import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  MapPin,
  Search,
  SlidersHorizontal,
  Ticket,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { api, ApiError, message } from '../lib/api'
import {
  bookingDto,
  category,
  categoryLabels,
  dateLabel,
  eventDto,
  money,
  rupeesToMinor,
  started,
  timeLabel,
} from '../lib/contracts'
import type { Event } from '../lib/contracts'
import {
  Empty,
  Field,
  ImageArt,
  Notice,
  Pagination,
  QueryError,
  Skeleton,
} from '../components/ui'
import { useClock } from '../lib/use-clock'
import { eventKey, getEvent } from './event-data'

const defaults = {
  name: '',
  venue: '',
  category: '',
  from: '',
  to: '',
  min: '',
  max: '',
  sort: 'startsAt',
}

function useDebouncedText(name: string, venue: string) {
  const [text, setText] = useState({ name, venue })
  useEffect(() => {
    const timer = window.setTimeout(() => setText({ name, venue }), 260)
    return () => window.clearTimeout(timer)
  }, [name, venue])
  return text
}

function filterParams(filters: typeof defaults, page: number) {
  const query = new URLSearchParams({
    page: String(page),
    limit: '12',
    sort: filters.sort,
  })
  const { name, venue, category, from, to, min, max } = filters
  if (name.trim()) query.set('name', name.trim())
  if (venue.trim()) query.set('venue', venue.trim())
  if (category) query.set('category', category)
  if (from && to && from > to)
    return { error: 'The end date must be on or after the start date.' }
  if (from) query.set('from', new Date(`${from}T00:00:00.000`).toISOString())
  if (to) query.set('to', new Date(`${to}T23:59:59.999`).toISOString())
  const lower = min ? rupeesToMinor(min) : undefined
  const upper = max ? rupeesToMinor(max) : undefined
  if ((min && lower === undefined) || (max && upper === undefined))
    return { error: 'Enter prices in rupees with up to two decimal places.' }
  if (lower !== undefined && upper !== undefined && lower > upper)
    return { error: 'Maximum price must be at least the minimum price.' }
  if (lower !== undefined) query.set('minPriceMinor', String(lower))
  if (upper !== undefined) query.set('maxPriceMinor', String(upper))
  return { query: query.toString() }
}

function EventCard({ event }: { event: Event }) {
  return (
    <article className="event-card">
      <Link to={`/events/${event.id}`} className="card-link">
        <div className="card-cover">
          <ImageArt event={event} />
          <span className="category-tag">{categoryLabels[event.category]}</span>
        </div>
        <div className="card-body">
          <div className="card-date">
            {dateLabel(event.startsAt)} · {timeLabel(event.startsAt)}
          </div>
          <h2>{event.name}</h2>
          <p className="row muted">
            <MapPin size={15} aria-hidden="true" /> {event.venue}
          </p>
          <div className="card-foot">
            <strong>{money(event.ticketPriceMinor)}</strong>
            <span className={event.availableSeats ? 'muted' : 'status sold'}>
              {event.availableSeats
                ? `${event.availableSeats} left`
                : 'Sold out'}
            </span>
            <ArrowRight size={18} aria-hidden="true" />
          </div>
        </div>
      </Link>
    </article>
  )
}

export function Discovery() {
  const [filters, setFilters] = useState(defaults)
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState(false)
  const text = useDebouncedText(filters.name, filters.venue)
  const search = filterParams({ ...filters, ...text }, page)
  const result = useQuery({
    queryKey: ['events', 'discover', search.query],
    enabled: !!search.query,
    queryFn: ({ signal }) =>
      api(`/events/search?${search.query}`, eventDto.array(), { signal }),
  })
  function change(key: keyof typeof defaults, value: string) {
    setFilters((previous) => ({ ...previous, [key]: value }))
    setPage(1)
  }
  function reset() {
    setFilters(defaults)
    setPage(1)
  }
  const active = Object.entries(filters).some(
    ([key, value]) => value !== defaults[key as keyof typeof defaults],
  )

  return (
    <main className="wrap page discovery" id="main-content">
      <section className="discovery-hero">
        <div>
          <h1>
            Find your next
            <br />
            night out.
          </h1>
          <p>Discover upcoming concerts, games, theatre, and more.</p>
          <a href="#upcoming" className="hero-link">
            Explore events <ArrowRight size={17} />
          </a>
        </div>
      </section>
      <section className="results" id="upcoming" aria-labelledby="events-title">
        <div className="section-heading">
          <h2 id="events-title">Upcoming events</h2>
        </div>
        <div className="search-bar">
          <div className="search-input">
            <Search size={19} aria-hidden="true" />
            <input
              aria-label="Search events by name"
              placeholder="Search events by name"
              maxLength={100}
              value={filters.name}
              onChange={(e) => change('name', e.target.value)}
            />
          </div>
          <button
            className="button light"
            type="button"
            aria-expanded={expanded}
            aria-controls="event-filters"
            onClick={() => setExpanded(!expanded)}
          >
            <SlidersHorizontal size={17} /> Filters
          </button>
        </div>
        <div className="category-row" aria-label="Event categories">
          <button
            className="chip"
            type="button"
            aria-pressed={!filters.category}
            onClick={() => change('category', '')}
          >
            All events
          </button>
          {category.options.map((item) => (
            <button
              className="chip"
              type="button"
              key={item}
              aria-pressed={filters.category === item}
              onClick={() => change('category', item)}
            >
              {categoryLabels[item]}
            </button>
          ))}
        </div>
        <div id="event-filters" hidden={!expanded} className="filters">
          <Field label="Venue">
            <input
              maxLength={100}
              value={filters.venue}
              onChange={(e) => change('venue', e.target.value)}
            />
          </Field>
          <Field label="From date">
            <input
              type="date"
              value={filters.from}
              onChange={(e) => change('from', e.target.value)}
            />
          </Field>
          <Field label="To date">
            <input
              type="date"
              value={filters.to}
              onChange={(e) => change('to', e.target.value)}
            />
          </Field>
          <Field label="Minimum price (₹)">
            <input
              inputMode="decimal"
              value={filters.min}
              onChange={(e) => change('min', e.target.value)}
            />
          </Field>
          <Field label="Maximum price (₹)">
            <input
              inputMode="decimal"
              value={filters.max}
              onChange={(e) => change('max', e.target.value)}
            />
          </Field>
        </div>
        <div className="results-toolbar">
          <span className="muted" aria-live="polite">
            {result.data?.meta
              ? `${result.data.meta.total} ${result.data.meta.total === 1 ? 'event' : 'events'}`
              : ''}
          </span>
          <div className="row">
            {active && (
              <button className="link-button" type="button" onClick={reset}>
                Reset filters
              </button>
            )}
            <select
              aria-label="Sort events"
              value={filters.sort}
              onChange={(e) => change('sort', e.target.value)}
            >
              <option value="startsAt">Soonest first</option>
              <option value="-startsAt">Latest first</option>
            </select>
          </div>
        </div>
        {search.error ? (
          <Notice error>{search.error}</Notice>
        ) : result.isPending ? (
          <Skeleton cards />
        ) : result.isError ? (
          <QueryError
            error={result.error}
            retry={() => void result.refetch()}
          />
        ) : result.data.data.length ? (
          <div className="card-grid">
            {result.data.data.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        ) : (
          <Empty title={active ? 'No matching events' : 'No upcoming events'}>
            <p>
              {active
                ? 'Try changing your search or filters.'
                : 'Check back for the next events.'}
            </p>
            {active && (
              <button className="button light" onClick={reset}>
                Clear filters
              </button>
            )}
          </Empty>
        )}
        <Pagination meta={result.data?.meta} onChange={setPage} />
      </section>
    </main>
  )
}

export function EventDetails() {
  const { id = '' } = useParams()
  const client = useQueryClient()
  const now = useClock()
  const [quantity, setQuantity] = useState('1')
  const result = useQuery({
    queryKey: eventKey(id),
    queryFn: ({ signal }) => getEvent(id, signal),
  })
  const mutation = useMutation({
    mutationFn: (tickets: number) =>
      api(`/events/${encodeURIComponent(id)}/book`, bookingDto, {
        method: 'POST',
        body: { tickets },
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['events'] }),
        client.invalidateQueries({ queryKey: ['bookings'] }),
      ])
    },
    onError: (error) => {
      if (error instanceof ApiError && [404, 409].includes(error.status))
        void result.refetch()
    },
  })
  if (result.isPending)
    return (
      <main className="wrap page" id="main-content">
        <Skeleton />
      </main>
    )
  if (result.isError && !result.data)
    return (
      <main className="wrap page" id="main-content">
        <QueryError error={result.error} retry={() => void result.refetch()} />
      </main>
    )
  const event = result.data?.data
  if (!event) return null
  const count = Number(quantity)
  const inPast = started(event, now)
  const allowed = !inPast && event.availableSeats > 0
  const valid =
    /^\d+$/.test(quantity) &&
    count >= 1 &&
    count <= event.availableSeats &&
    Number.isSafeInteger(count * event.ticketPriceMinor)
  return (
    <main className="wrap page" id="main-content">
      <Link className="back-link" to="/events">
        <ArrowLeft size={16} /> All events
      </Link>
      <div className="details-grid">
        <article className="event-detail">
          <ImageArt event={event} />
          <div className="detail-content">
            <span className="plain-category">
              {categoryLabels[event.category]}
            </span>
            <h1>{event.name}</h1>
            <p className="row">
              <CalendarDays size={18} /> {dateLabel(event.startsAt)} ·{' '}
              {timeLabel(event.startsAt)}
            </p>
            <p className="row">
              <MapPin size={18} /> {event.venue}
            </p>
            {event.description && (
              <p className="description">{event.description}</p>
            )}
          </div>
        </article>
        <aside className="booking-panel" aria-labelledby="booking-title">
          <h2 id="booking-title">Book tickets</h2>
          <p className="muted">
            {inPast
              ? 'This event has already started.'
              : event.availableSeats
                ? `${event.availableSeats} tickets available`
                : 'There are no tickets left.'}
          </p>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              if (allowed && valid && !started(event) && !mutation.isPending)
                mutation.mutate(count)
            }}
          >
            <Field
              label="Ticket quantity"
              error={
                allowed && !valid
                  ? `Enter a whole number from 1 to ${event.availableSeats} with a supported total.`
                  : undefined
              }
            >
              <input
                type="number"
                min={1}
                max={event.availableSeats}
                step={1}
                value={quantity}
                disabled={!allowed || mutation.isPending}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </Field>
            <dl className="price-list">
              <div>
                <dt>Price per ticket</dt>
                <dd>{money(event.ticketPriceMinor)}</dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd>
                  {allowed && valid
                    ? money(event.ticketPriceMinor * count)
                    : '—'}
                </dd>
              </div>
            </dl>
            <button
              className="button primary full"
              type="submit"
              disabled={!allowed || !valid || mutation.isPending}
            >
              <Ticket size={17} />{' '}
              {mutation.isPending
                ? 'Booking…'
                : inPast
                  ? 'Event started'
                  : !allowed
                    ? 'Sold out'
                    : 'Confirm booking'}
            </button>
          </form>
          {mutation.isError && (
            <Notice error>
              {message(mutation.error)}
              {mutation.error instanceof ApiError &&
              mutation.error.code === 'INSUFFICIENT_SEATS'
                ? ' Availability has been refreshed.'
                : ''}
            </Notice>
          )}
          {mutation.isSuccess && (
            <Notice>
              <CheckCircle2 size={17} /> Booking confirmed.{' '}
              <Link to="/bookings">View my bookings</Link>
            </Notice>
          )}
        </aside>
      </div>
    </main>
  )
}
