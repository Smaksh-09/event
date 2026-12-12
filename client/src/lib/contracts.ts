import { z } from 'zod'

export const userDto = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(['USER', 'ADMIN']),
})
export const category = z.enum([
  'concert',
  'conference',
  'sports',
  'theatre',
  'other',
])
export const categoryLabels: Record<z.infer<typeof category>, string> = {
  concert: 'Concerts',
  conference: 'Conferences',
  sports: 'Sports',
  theatre: 'Theatre',
  other: 'Other',
}
export const eventDto = z.object({
  id: z.string(),
  eventCode: z.string(),
  name: z.string(),
  venue: z.string(),
  category,
  startsAt: z.string(),
  ticketPriceMinor: z.number(),
  totalSeats: z.number(),
  availableSeats: z.number(),
  description: z.string().optional(),
  imageUrl: z.string().optional(),
})
export type Event = z.infer<typeof eventDto>
export const bookingDto = z.object({
  id: z.string(),
  eventId: z.string(),
  eventName: z.string(),
  eventCode: z.string(),
  tickets: z.number(),
  unitPriceMinor: z.number(),
  totalPriceMinor: z.number(),
  currency: z.literal('INR'),
  bookedAt: z.string(),
  status: z.enum(['CONFIRMED', 'CANCELLED']),
  cancelledAt: z.string().nullable(),
})
export type Booking = z.infer<typeof bookingDto>

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})
export const money = (minor: number) =>
  minor === 0 ? 'Free' : inr.format(minor / 100)
export const dateLabel = (value: string) =>
  new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
export const timeLabel = (value: string) =>
  new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(value))
export const started = (event: Event, now = Date.now()) =>
  new Date(event.startsAt).getTime() <= now

export function rupeesToMinor(value: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return undefined
  const [whole, fraction = ''] = value.split('.')
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(minor) ? minor : undefined
}
