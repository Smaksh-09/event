import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { api, ApiError, clearSession, sessionKey } from '../lib/api'
import { userDto } from '../lib/contracts'

export function useSession() {
  return useQuery({
    queryKey: sessionKey,
    queryFn: async ({ signal }) => {
      try {
        return (await api('/auth/me', userDto, { signal })).data
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null
        throw error
      }
    },
  })
}

export function useLogout() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api('/auth/logout', z.object({ signedOut: z.literal(true) }), {
        method: 'POST',
      }),
    onSuccess: () => clearSession(client),
  })
}
