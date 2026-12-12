import { useState } from 'react'
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Ticket } from 'lucide-react'
import { api, message } from '../lib/api'
import { bookingDto, dateLabel, money, started } from '../lib/contracts'
import type { Booking } from '../lib/contracts'
import {
  Empty,
  Modal,
  Notice,
  Pagination,
  QueryError,
  Skeleton,
} from '../components/ui'
import { useClock } from '../lib/use-clock'
import { eventKey, getEvent } from './event-data'

export function Bookings() {
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Booking>()
  const [confirmed, setConfirmed] = useState(false)
  const client = useQueryClient()
  const now = useClock()
  const history = useQuery({
    queryKey: ['bookings', page],
    queryFn: ({ signal }) =>
      api(`/bookings/me?page=${page}&limit=12`, bookingDto.array(), { signal }),
  })
  const ids = Array.from(
    new Set(
      history.data?.data
        .filter((booking) => booking.status === 'CONFIRMED')
        .map((booking) => booking.eventId),
    ),
  )
  const events = useQueries({
    queries: ids.map((id) => ({
      queryKey: eventKey(id),
      queryFn: ({ signal }: { signal: AbortSignal }) => getEvent(id, signal),
    })),
  })
  const lookup = new Map(ids.map((id, index) => [id, events[index]]))
  const cancellation = useMutation({
    mutationFn: (booking: Booking) =>
      api(`/bookings/${encodeURIComponent(booking.id)}/cancel`, bookingDto, {
        method: 'POST',
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['bookings'] }),
        client.invalidateQueries({ queryKey: ['events'] }),
      ])
      setSelected(undefined)
      setConfirmed(true)
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: ['bookings'] })
      void client.invalidateQueries({ queryKey: ['events'] })
    },
  })
  return (
    <main className="wrap page" id="main-content">
      <div className="page-heading">
        <h1>My bookings</h1>
        <p>View your tickets and manage your reservations.</p>
      </div>
      {confirmed && (
        <Notice>Booking cancelled. Your tickets have been released.</Notice>
      )}
      {history.isPending ? (
        <Skeleton />
      ) : history.isError ? (
        <QueryError
          error={history.error}
          retry={() => void history.refetch()}
        />
      ) : history.data.data.length === 0 ? (
        <Empty title="No bookings yet">
          <p>Your confirmed and cancelled bookings will appear here.</p>
          <Link className="button primary" to="/events">
            Explore events
          </Link>
        </Empty>
      ) : (
        <div className="booking-list">
          {history.data.data.map((booking) => {
            const event = lookup.get(booking.eventId)
            const past = event?.data && started(event.data.data, now)
            const eligible =
              booking.status === 'CONFIRMED' && !!event?.data && !past
            return (
              <article className="booking-row" key={booking.id}>
                <div className="booking-icon">
                  <Ticket size={25} aria-hidden="true" />
                </div>
                <div>
                  <span className="record-code">{booking.eventCode}</span>
                  <h2>{booking.eventName}</h2>
                  <p className="muted">
                    {booking.tickets}{' '}
                    {booking.tickets === 1 ? 'ticket' : 'tickets'} · Booked{' '}
                    {dateLabel(booking.bookedAt)}
                  </p>
                </div>
                <div className="booking-status">
                  <strong>{money(booking.totalPriceMinor)}</strong>
                  <span
                    className={`status ${booking.status === 'CANCELLED' ? 'sold' : 'confirmed'}`}
                  >
                    {booking.status === 'CANCELLED' ? 'Cancelled' : 'Confirmed'}
                  </span>
                </div>
                {booking.status === 'CONFIRMED' && (
                  <button
                    className="button light"
                    disabled={!eligible}
                    onClick={() => {
                      cancellation.reset()
                      setSelected(booking)
                      setConfirmed(false)
                    }}
                  >
                    {past
                      ? 'Event started'
                      : event?.isPending
                        ? 'Checking event…'
                        : event?.isError
                          ? 'Event unavailable'
                          : 'Cancel booking'}
                  </button>
                )}
              </article>
            )
          })}
        </div>
      )}
      <Pagination meta={history.data?.meta} onChange={setPage} />
      {selected && (
        <Modal
          title="Cancel this booking?"
          busy={cancellation.isPending}
          onClose={() => setSelected(undefined)}
        >
          <p>
            Your {selected.tickets === 1 ? 'ticket' : 'tickets'} for{' '}
            {selected.eventName} will be released.
          </p>
          {cancellation.isError && (
            <Notice error>{message(cancellation.error)}</Notice>
          )}
          <div className="dialog-actions">
            <button
              className="button light"
              disabled={cancellation.isPending}
              onClick={() => setSelected(undefined)}
            >
              Keep booking
            </button>
            <button
              className="button danger"
              disabled={cancellation.isPending}
              onClick={() => cancellation.mutate(selected)}
            >
              {cancellation.isPending ? 'Cancelling…' : 'Confirm cancellation'}
            </button>
          </div>
        </Modal>
      )}
    </main>
  )
}
