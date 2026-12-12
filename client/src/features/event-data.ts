import { api } from '../lib/api'
import { eventDto } from '../lib/contracts'

export const eventKey = (id: string) => ['events', 'detail', id]
export const getEvent = (id: string, signal?: AbortSignal) =>
  api(`/events/${encodeURIComponent(id)}`, eventDto, { signal })
