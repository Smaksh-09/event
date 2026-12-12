import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { z } from 'zod'
import {
  Empty,
  Field,
  Modal,
  Notice,
  Pagination,
  QueryError,
  Skeleton,
} from '../components/ui'
import { useClock } from '../lib/use-clock'
import { api, ApiError, message } from '../lib/api'
import {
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

const capacity = 1_000_000
const maxSeats = (max: number) =>
  z
    .string()
    .refine(
      (value) =>
        /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= max,
      `Enter a whole number from 1 to ${max.toLocaleString('en-IN')}.`,
    )
const text = (max: number, label: string) =>
  z.string().trim().min(1, `Enter ${label}.`).max(max)
const editorSchema = z.object({
  eventCode: text(40, 'an event code'),
  name: text(160, 'an event name'),
  venue: text(160, 'a venue'),
  category,
  startsAt: z
    .string()
    .refine(
      (value) => new Date(value).getTime() > Date.now(),
      'Choose a future date and time.',
    ),
  price: z
    .string()
    .refine(
      (value) => rupeesToMinor(value) !== undefined,
      'Enter a price in rupees with up to two decimals.',
    ),
  totalSeats: z.string(),
  description: z.string().trim().max(2000),
  imageUrl: z
    .string()
    .trim()
    .max(2048)
    .refine(
      (value) => !value || (/^https?:\/\//i.test(value) && URL.canParse(value)),
      'Enter a valid HTTP or HTTPS image URL.',
    ),
})
type Editor = z.infer<typeof editorSchema>
type Action =
  { kind: 'create' } | { kind: 'edit' | 'delete' | 'seats'; event: Event }

function localDateTime(value: string) {
  const time = new Date(value)
  return new Date(time.getTime() - time.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}

function adminError(error: unknown) {
  if (error instanceof ApiError && error.code === 'EVENT_MUTATION_CONFLICT') {
    return 'This change is no longer allowed. Check the event start time, confirmed bookings, or capacity.'
  }
  return message(error)
}

function EventEditor({
  event,
  close,
  saved,
}: {
  event?: Event
  close: () => void
  saved: (text: string) => Promise<void>
}) {
  const restricted = !!event && event.availableSeats < event.totalSeats
  const schema = event
    ? editorSchema
    : editorSchema.extend({ totalSeats: maxSeats(capacity) })
  const form = useForm<Editor>({
    resolver: zodResolver(schema),
    defaultValues: {
      eventCode: event?.eventCode ?? '',
      name: event?.name ?? '',
      venue: event?.venue ?? '',
      category: event?.category ?? 'concert',
      startsAt: event ? localDateTime(event.startsAt) : '',
      price: event ? String(event.ticketPriceMinor / 100) : '',
      totalSeats: '',
      description: event?.description ?? '',
      imageUrl: event?.imageUrl ?? '',
    },
  })
  const action = useMutation({
    mutationFn: (values: Editor) => {
      const ticketPriceMinor = rupeesToMinor(values.price)
      const body = {
        name: values.name,
        category: values.category,
        ticketPriceMinor,
        description: values.description,
        imageUrl: values.imageUrl || undefined,
        ...(restricted
          ? {}
          : {
              eventCode: values.eventCode,
              venue: values.venue,
              startsAt: new Date(values.startsAt).toISOString(),
            }),
        ...(event ? {} : { totalSeats: Number(values.totalSeats) }),
      }
      return api(event ? `/events/${event.id}` : '/events', eventDto, {
        method: event ? 'PUT' : 'POST',
        body,
      })
    },
    onSuccess: () => saved(event ? 'Event updated.' : 'Event created.'),
  })
  const errors = form.formState.errors
  return (
    <Modal
      title={event ? 'Edit event' : 'Create event'}
      onClose={close}
      busy={action.isPending}
    >
      {restricted && (
        <p className="muted">
          Confirmed bookings lock the event code, venue, and start time.
        </p>
      )}
      <form
        noValidate
        onSubmit={form.handleSubmit((values) => action.mutate(values))}
      >
        <div className="form-grid">
          <Field label="Event name" error={errors.name?.message}>
            <input
              {...form.register('name')}
              maxLength={160}
              aria-invalid={!!errors.name}
            />
          </Field>
          <Field label="Event code" error={errors.eventCode?.message}>
            <input
              {...form.register('eventCode')}
              maxLength={40}
              readOnly={restricted}
              aria-invalid={!!errors.eventCode}
            />
          </Field>
          <Field label="Venue" error={errors.venue?.message}>
            <input
              {...form.register('venue')}
              maxLength={160}
              readOnly={restricted}
              aria-invalid={!!errors.venue}
            />
          </Field>
          <Field label="Category" error={errors.category?.message}>
            <select {...form.register('category')}>
              {category.options.map((item) => (
                <option key={item} value={item}>
                  {categoryLabels[item]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Start date and time" error={errors.startsAt?.message}>
            <input
              type="datetime-local"
              {...form.register('startsAt')}
              readOnly={restricted}
              aria-invalid={!!errors.startsAt}
            />
          </Field>
          <Field label="Ticket price (₹)" error={errors.price?.message}>
            <input
              inputMode="decimal"
              {...form.register('price')}
              aria-invalid={!!errors.price}
            />
          </Field>
          {!event && (
            <Field label="Total seats" error={errors.totalSeats?.message}>
              <input
                inputMode="numeric"
                {...form.register('totalSeats')}
                aria-invalid={!!errors.totalSeats}
              />
            </Field>
          )}
          <Field label="Image URL (optional)" error={errors.imageUrl?.message}>
            <input
              type="url"
              {...form.register('imageUrl')}
              aria-invalid={!!errors.imageUrl}
            />
          </Field>
        </div>
        <Field
          label="Description (optional)"
          error={errors.description?.message}
        >
          <textarea
            {...form.register('description')}
            rows={3}
            maxLength={2000}
          />
        </Field>
        {action.isError && <Notice error>{adminError(action.error)}</Notice>}
        <div className="dialog-actions">
          <button
            type="button"
            className="button light"
            disabled={action.isPending}
            onClick={close}
          >
            Cancel
          </button>
          <button className="button primary" disabled={action.isPending}>
            {action.isPending ? 'Saving…' : 'Save event'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function InventoryAction({
  action,
  close,
  saved,
}: {
  action: { kind: 'delete' | 'seats'; event: Event }
  close: () => void
  saved: (text: string) => Promise<void>
}) {
  const deleting = action.kind === 'delete'
  const schema = z.object({
    seats: maxSeats(capacity - action.event.totalSeats),
  })
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { seats: '' },
  })
  const mutation = useMutation({
    mutationFn: async (seats?: string) => {
      if (deleting)
        return api(
          `/events/${action.event.id}`,
          z.object({ id: z.string(), deleted: z.literal(true) }),
          { method: 'DELETE' },
        )
      return api(`/events/${action.event.id}/add-seats`, eventDto, {
        method: 'POST',
        body: { seats: Number(seats) },
      })
    },
    onSuccess: () => saved(deleting ? 'Event deleted.' : 'Seats added.'),
  })
  return (
    <Modal
      title={deleting ? 'Delete this event?' : 'Add seats'}
      onClose={close}
      busy={mutation.isPending}
    >
      <p>
        {deleting
          ? `${action.event.name} will no longer appear in discovery.`
          : `Add capacity to ${action.event.name}. Current capacity: ${action.event.totalSeats}.`}
      </p>
      <form
        noValidate
        onSubmit={
          deleting
            ? (e) => {
                e.preventDefault()
                mutation.mutate(undefined)
              }
            : form.handleSubmit(({ seats }) => mutation.mutate(seats))
        }
      >
        {!deleting && (
          <Field
            label="Additional seats"
            error={form.formState.errors.seats?.message}
          >
            <input inputMode="numeric" {...form.register('seats')} />
          </Field>
        )}
        {mutation.isError && (
          <Notice error>{adminError(mutation.error)}</Notice>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="button light"
            onClick={close}
            disabled={mutation.isPending}
          >
            Cancel
          </button>
          <button
            className={`button ${deleting ? 'danger' : 'primary'}`}
            disabled={mutation.isPending}
          >
            {mutation.isPending
              ? 'Saving…'
              : deleting
                ? 'Delete event'
                : 'Add seats'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function AdminEvents() {
  const [page, setPage] = useState(1)
  const [action, setAction] = useState<Action>()
  const [feedback, setFeedback] = useState('')
  const client = useQueryClient()
  const now = useClock()
  const events = useQuery({
    queryKey: ['events', 'admin', page],
    queryFn: ({ signal }) =>
      api(`/admin/events?page=${page}&limit=12`, eventDto.array(), { signal }),
  })
  async function saved(text: string) {
    if (action?.kind === 'delete' && events.data?.data.length === 1 && page > 1)
      setPage(page - 1)
    await client.invalidateQueries({ queryKey: ['events'] })
    setAction(undefined)
    setFeedback(text)
  }
  return (
    <main className="wrap page" id="main-content">
      <header className="page-heading row between admin-heading">
        <div>
          <h1>Manage events</h1>
          <p>Create listings, update details, and manage ticket capacity.</p>
        </div>
        <button
          className="button primary"
          onClick={() => {
            setFeedback('')
            setAction({ kind: 'create' })
          }}
        >
          <Plus size={19} /> New event
        </button>
      </header>
      {feedback && <Notice>{feedback}</Notice>}
      {events.isPending ? (
        <Skeleton />
      ) : events.isError ? (
        <QueryError error={events.error} retry={() => void events.refetch()} />
      ) : events.data.data.length === 0 ? (
        <Empty title="No events">
          <p>Create an event to start accepting bookings.</p>
        </Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="visually-hidden">
              All events and their available ticket capacity
            </caption>
            <thead>
              <tr>
                <th scope="col">Event</th>
                <th scope="col">Starts</th>
                <th scope="col">Capacity</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {events.data.data.map((event) => {
                const past = started(event, now)
                const hasBookings = event.availableSeats < event.totalSeats
                const canAdd = !past && event.totalSeats < capacity
                return (
                  <tr key={event.id}>
                    <th scope="row">
                      <span className="record-code">{event.eventCode}</span>
                      <strong>{event.name}</strong>
                      <span className="muted">
                        {event.venue} · {money(event.ticketPriceMinor)}
                      </span>
                    </th>
                    <td>
                      {dateLabel(event.startsAt)}
                      <span className="muted">{timeLabel(event.startsAt)}</span>
                    </td>
                    <td>
                      {event.availableSeats} / {event.totalSeats} available
                    </td>
                    <td>
                      <span
                        className={`status ${past || !event.availableSeats ? 'sold' : 'confirmed'}`}
                      >
                        {past
                          ? 'Started'
                          : event.availableSeats
                            ? 'Upcoming'
                            : 'Sold out'}
                      </span>
                    </td>
                    <td>
                      <div className="table-actions">
                        <button
                          className="icon-button"
                          disabled={past}
                          title={past ? 'Event already started' : 'Edit event'}
                          aria-label={`Edit ${event.name}`}
                          onClick={() => setAction({ kind: 'edit', event })}
                        >
                          <Pencil size={17} />
                        </button>
                        <button
                          className="icon-button"
                          disabled={!canAdd}
                          title={canAdd ? 'Add seats' : 'Cannot add seats'}
                          aria-label={`Add seats to ${event.name}`}
                          onClick={() => setAction({ kind: 'seats', event })}
                        >
                          <Plus size={18} />
                        </button>
                        <button
                          className="icon-button destructive"
                          disabled={hasBookings}
                          title={
                            hasBookings
                              ? 'Confirmed bookings prevent deletion'
                              : 'Delete event'
                          }
                          aria-label={`Delete ${event.name}`}
                          onClick={() => setAction({ kind: 'delete', event })}
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                      {hasBookings && (
                        <small className="muted">Confirmed bookings</small>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination meta={events.data?.meta} onChange={setPage} />
      {action?.kind === 'create' && (
        <EventEditor close={() => setAction(undefined)} saved={saved} />
      )}
      {action?.kind === 'edit' && (
        <EventEditor
          event={action.event}
          close={() => setAction(undefined)}
          saved={saved}
        />
      )}
      {action && (action.kind === 'delete' || action.kind === 'seats') && (
        <InventoryAction
          action={{ kind: action.kind, event: action.event }}
          close={() => setAction(undefined)}
          saved={saved}
        />
      )}
    </main>
  )
}
