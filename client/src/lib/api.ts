import { QueryCache, QueryClient, MutationCache } from '@tanstack/react-query'
import { z } from 'zod'

const configuredBase: string | undefined = import.meta.env.VITE_API_BASE_URL
const base = (configuredBase?.trim() || '/api').replace(/\/+$/, '')

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const pageMeta = z.object({
  page: z.number(),
  limit: z.number(),
  total: z.number(),
  totalPages: z.number(),
})
export type PageMeta = z.infer<typeof pageMeta>
const errorEnvelope = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
})

export async function api<T>(
  path: string,
  schema: z.ZodType<T>,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
) {
  let response: Response
  try {
    response = await fetch(`${base}${path}`, {
      method: options.method ?? 'GET',
      signal: options.signal,
      credentials: 'include',
      headers:
        options.body === undefined
          ? undefined
          : { 'Content-Type': 'application/json' },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new ApiError(
      0,
      'NETWORK',
      'Could not reach Eventra. Check your connection and try again.',
    )
  }
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const parsed = errorEnvelope.safeParse(payload)
    throw new ApiError(
      response.status,
      parsed.data?.error.code ?? 'HTTP_ERROR',
      parsed.data?.error.message ??
        'The server could not complete the request.',
    )
  }
  const parsed = z
    .object({ success: z.literal(true), data: schema, meta: z.unknown() })
    .safeParse(payload)
  if (!parsed.success)
    throw new ApiError(
      response.status,
      'INVALID_RESPONSE',
      'Eventra returned an unexpected response.',
    )
  const meta = pageMeta.safeParse(parsed.data.meta).data
  return { data: parsed.data.data, meta }
}

export const message = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : 'Something went wrong. Please try again.'

export const sessionKey = ['session']
export function clearSession(client: QueryClient) {
  client.setQueryData(sessionKey, null)
  client.removeQueries({
    predicate: (query) => query.queryKey[0] !== 'session',
  })
}

export function createQueryClient() {
  function expire(error: unknown) {
    if (error instanceof ApiError && error.code === 'UNAUTHORIZED')
      clearSession(client)
  }
  const client = new QueryClient({
    queryCache: new QueryCache({ onError: expire }),
    mutationCache: new MutationCache({ onError: expire }),
    defaultOptions: { queries: { staleTime: 15_000, retry: false } },
  })
  return client
}
