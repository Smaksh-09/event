import { useMutation, useQueryClient } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import {
  Link,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { z } from 'zod'
import { api, clearSession, message, sessionKey } from '../lib/api'
import { userDto } from '../lib/contracts'
import { Brand, Field, Notice, QueryError, Skeleton } from '../components/ui'

import { useSession } from './session'

export function Protected({ admin }: { admin?: boolean }) {
  const session = useSession()
  const location = useLocation()
  if (session.isPending)
    return (
      <main className="wrap page">
        <Skeleton />
      </main>
    )
  if (session.isError)
    return (
      <main className="wrap page">
        <QueryError
          error={session.error}
          retry={() => void session.refetch()}
        />
      </main>
    )
  if (!session.data)
    return (
      <Navigate
        to="/login"
        state={{ returnTo: location.pathname + location.search }}
        replace
      />
    )
  if (admin && session.data.role !== 'ADMIN')
    return (
      <div className="state">
        <h1>Admin access required</h1>
        <Link to="/events" className="button light">
          Back to events
        </Link>
      </div>
    )
  return <Outlet />
}

const password = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .refine(
    (value) => new TextEncoder().encode(value).length <= 72,
    'Use a shorter password.',
  )
const authSchema = (register: boolean) =>
  z.object({
    email: z.string().trim().max(254).email('Enter a valid email address.'),
    password,
    name: register
      ? z.string().trim().min(1, 'Enter your name.').max(100)
      : z.string(),
  })
type AuthValues = z.infer<ReturnType<typeof authSchema>>

export function AuthPage({ register = false }: { register?: boolean }) {
  const session = useSession()
  const client = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const state: unknown = location.state
  const parsed = z
    .object({
      returnTo: z
        .string()
        .refine(
          (path) =>
            path.startsWith('/') &&
            !path.startsWith('//') &&
            !path.includes('\\'),
        ),
    })
    .safeParse(state)
  const next = parsed.data?.returnTo ?? '/events'
  const form = useForm<AuthValues>({
    resolver: zodResolver(authSchema(register)),
    defaultValues: { name: '', email: '', password: '' },
  })
  const mutation = useMutation({
    mutationFn: ({ name, ...fields }: AuthValues) =>
      api(register ? '/auth/register' : '/auth/login', userDto, {
        method: 'POST',
        body: register ? { ...fields, name } : fields,
      }),
    onSuccess: ({ data }) => {
      clearSession(client)
      client.setQueryData(sessionKey, data)
      void navigate(next, { replace: true })
    },
  })
  if (session.data) return <Navigate to={next} replace />
  const errors = form.formState.errors
  return (
    <main className="auth-layout">
      <section className="auth-photo" aria-label="Concert audience">
        <div className="auth-photo-content">
          <span className="photo-index">EVENTRA / LIVE EVENTS</span>
          <p>
            Good nights
            <br />
            start here.
          </p>
        </div>
      </section>
      <section className="auth-panel">
        <Brand />
        <div className="auth-form">
          <h1>{register ? 'Create an account' : 'Welcome back.'}</h1>
          <p>
            {register
              ? 'Find events and keep all your bookings in one place.'
              : 'Sign in to explore events and manage your tickets.'}
          </p>
          {session.isError && <Notice error>{message(session.error)}</Notice>}
          <form
            noValidate
            onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
          >
            {register && (
              <Field label="Name" error={errors.name?.message}>
                <input
                  {...form.register('name')}
                  autoComplete="name"
                  aria-invalid={!!errors.name}
                />
              </Field>
            )}
            <Field label="Email address" error={errors.email?.message}>
              <input
                type="email"
                {...form.register('email')}
                autoComplete="email"
                aria-invalid={!!errors.email}
              />
            </Field>
            <Field label="Password" error={errors.password?.message}>
              <input
                type="password"
                {...form.register('password')}
                autoComplete={register ? 'new-password' : 'current-password'}
                aria-invalid={!!errors.password}
              />
            </Field>
            {mutation.isError && (
              <Notice error>{message(mutation.error)}</Notice>
            )}
            <button
              type="submit"
              className="button primary full"
              disabled={mutation.isPending || session.isPending}
            >
              {mutation.isPending
                ? 'Please wait…'
                : register
                  ? 'Create account'
                  : 'Sign in'}
              <ArrowRight size={17} />
            </button>
          </form>
          <p className="auth-switch">
            {register ? 'Already have an account?' : 'New to Eventra?'}{' '}
            <Link to={register ? '/login' : '/register'} state={state}>
              {register ? 'Sign in' : 'Create an account'}
            </Link>
          </p>
        </div>
      </section>
    </main>
  )
}
