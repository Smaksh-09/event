import { cloneElement, useEffect, useId, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Ticket, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { PageMeta } from '../lib/api'
import { message } from '../lib/api'
import type { Event } from '../lib/contracts'

export function Brand() {
  return (
    <Link to="/events" className="brand" aria-label="Eventra home">
      <Ticket aria-hidden="true" size={24} />
      <span>
        eventra<span className="brand-dot">.</span>
      </span>
    </Link>
  )
}

type FieldControl = ReactElement<{
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}>

export function Field({
  label,
  error,
  children,
}: {
  label: string
  error?: string
  children: FieldControl
}) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, {
        id,
        'aria-invalid': Boolean(error),
        'aria-describedby': error ? `${id}-error` : undefined,
      })}
      {error && (
        <small id={`${id}-error`} className="field-error" role="alert">
          {error}
        </small>
      )}
    </div>
  )
}

export function Notice({
  children,
  error = false,
}: {
  children: ReactNode
  error?: boolean
}) {
  return (
    <div
      className={error ? 'notice error' : 'notice'}
      role={error ? 'alert' : 'status'}
    >
      {children}
    </div>
  )
}

export function QueryError({
  error,
  retry,
}: {
  error: unknown
  retry: () => void
}) {
  return (
    <div className="state">
      <h2>Couldn’t load this page</h2>
      <p>{message(error)}</p>
      <button className="button light" type="button" onClick={retry}>
        Try again
      </button>
    </div>
  )
}

export function Empty({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <div className="state">
      <Ticket aria-hidden="true" />
      <h2>{title}</h2>
      {children}
    </div>
  )
}

export function Skeleton({ cards = false }: { cards?: boolean }) {
  return (
    <div
      className={cards ? 'card-grid' : 'skeleton-stack'}
      role="status"
      aria-label="Loading"
    >
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className={cards ? 'skeleton skeleton-card' : 'skeleton'}
        />
      ))}
    </div>
  )
}

export function Pagination({
  meta,
  onChange,
}: {
  meta?: PageMeta
  onChange: (page: number) => void
}) {
  if (!meta || meta.totalPages < 2) return null
  return (
    <nav className="pagination" aria-label="Pagination">
      <button
        className="button light"
        type="button"
        disabled={meta.page <= 1}
        onClick={() => onChange(meta.page - 1)}
      >
        <ArrowLeft size={16} /> Previous
      </button>
      <span>
        Page {meta.page} of {Math.min(meta.totalPages, 10000)}
      </span>
      <button
        className="button light"
        type="button"
        disabled={meta.page >= Math.min(meta.totalPages, 10000)}
        onClick={() => onChange(meta.page + 1)}
      >
        Next <ArrowRight size={16} />
      </button>
    </nav>
  )
}

export function Modal({
  title,
  onClose,
  busy,
  children,
}: {
  title: string
  onClose: () => void
  busy?: boolean
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const el = dialog.current
    if (el && !el.open) el.showModal()
    return () => {
      if (el?.open) el.close()
    }
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="row between">
        <h2 id={id}>{title}</h2>
        <button
          className="icon-button"
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label="Close dialog"
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function ImageArt({ event }: { event: Event }) {
  const [failed, setFailed] = useState<string>()
  const source =
    event.imageUrl ||
    (event.category === 'concert' ? '/eventra-live.jpg' : undefined)
  return (
    <div className={`event-art art-${event.category}`}>
      {source && failed !== source ? (
        <img
          src={source}
          alt=""
          loading="lazy"
          onError={() => setFailed(source)}
        />
      ) : (
        <Ticket size={58} strokeWidth={1} aria-hidden="true" />
      )}
    </div>
  )
}
