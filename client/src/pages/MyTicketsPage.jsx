import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { useCurrentTime } from '../hooks/useCurrentTime'
import { createEventCalendar } from '../lib/eventCalendar'
import TicketFeedbackForm from './TicketFeedbackForm'
import './MyTicketsPage.css'

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
})
const statuses = {
  CONFIRMED: 'Confirmed',
  CANCELLED: 'Cancelled',
  CHECKED_IN: 'Checked in',
}

function Ticket({ record, onCancel, busy, now, request, onSessionExpired }) {
  const [confirming, setConfirming] = useState(false)
  const [copyNotice, setCopyNotice] = useState('')
  const [calendarError, setCalendarError] = useState('')
  const [showFeedback, setShowFeedback] = useState(false)
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(record.hasFeedback)
  const { event, eventId, ticketCode } = record
  const eventCancelled = event?.status === 'CANCELLED'
  const status = eventCancelled ? 'CANCELLED' : record.status
  const statusLabel = eventCancelled ? 'Event cancelled' : statuses[status]
  const canReview = eventId && status === 'CHECKED_IN' && Date.parse(event?.endAt) <= now
  const title = event?.title ?? 'Event no longer available'
  const canCancel = status === 'CONFIRMED' && Date.parse(event?.startAt) > now
  const calendar = createEventCalendar(record)

  function downloadCalendar() {
    if (!calendar) return
    setCalendarError('')
    try {
      const file = new Blob([calendar.content], {
        type: 'text/calendar;charset=utf-8',
      })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = calendar.filename
      document.body.append(link)
      try {
        link.click()
      } finally {
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch {
      setCalendarError('Unable to download the calendar file. Try again.')
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(ticketCode)
      setCopyNotice('Code copied.')
    } catch {
      setCopyNotice('Select the code to copy it.')
    }
  }

  return (
    <article
      className={'my-ticket' + (eventCancelled ? ' is-event-cancelled' : '')}
      aria-labelledby={'ticket-title-' + record._id}
    >
      <div className="my-ticket-info">
        <span className={'my-ticket-status is-' + status.toLowerCase()}>
          {statusLabel}
        </span>
        <h2 id={'ticket-title-' + record._id}>{title}</h2>
        {event && (
          <>
            <p>
              <time dateTime={event.startAt}>
                {dateFormat.format(new Date(event.startAt))}
              </time>
            </p>
            {!eventCancelled && (
              <p>
                {event.location ||
                  (event.mode === 'ONLINE' ? 'Online' : 'On campus')}
              </p>
            )}
          </>
        )}
        {eventCancelled && (
          <div className="my-ticket-cancellation">
            <p>This ticket is no longer valid.</p>
            {event.cancellationReason && <p>{event.cancellationReason}</p>}
          </div>
        )}
        {!eventCancelled && (event?.isPublic ||
          canCancel ||
          (eventId && status !== 'CANCELLED')) && (
          <div className="my-ticket-actions">
            {eventId && status !== 'CANCELLED' && (
              <a href={'#/events/' + eventId + '/questions'}>Event Q&amp;A</a>
            )}
            {event?.isPublic && <a href={'#/events/' + eventId}>View event</a>}
            {calendar && (
              <button
                className="my-ticket-action-link"
                type="button"
                disabled={busy}
                aria-label={'Add ' + title + ' to calendar'}
                onClick={downloadCalendar}
              >
                Add to calendar
              </button>
            )}
            {canReview && !feedbackSubmitted && !showFeedback && (
              <button
                className="my-ticket-action-link"
                type="button"
                onClick={() => setShowFeedback(true)}
              >
                Leave feedback
              </button>
            )}
            {canCancel && !confirming && (
              <button
                className="button button-secondary button-small"
                type="button"
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                Cancel registration
              </button>
            )}
          </div>
        )}
        {feedbackSubmitted && (
          <p className="my-ticket-feedback-status" role="status">Feedback submitted.</p>
        )}
        {canReview && showFeedback && !feedbackSubmitted && (
          <TicketFeedbackForm
            eventId={eventId}
            request={request}
            onSessionExpired={onSessionExpired}
            onClose={() => setShowFeedback(false)}
            onSubmitted={() => {
              setShowFeedback(false)
              setFeedbackSubmitted(true)
            }}
          />
        )}
        {calendarError && (
          <p className="form-error" role="alert">
            {calendarError}
          </p>
        )}
        {canCancel && confirming && (
          <div className="my-ticket-confirm">
            <p>Cancel your registration for this event?</p>
            <div className="my-ticket-actions">
              <button
                type="button"
                className="button button-secondary button-small"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                Keep ticket
              </button>
              <button
                type="button"
                className="button button-primary button-small"
                disabled={busy}
                onClick={async () => {
                  if (await onCancel(record)) {
                    setConfirming(false)
                    setCopyNotice('')
                  }
                }}
              >
                {busy ? 'Cancelling…' : 'Confirm cancellation'}
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="my-ticket-stub">
        <p>{status === 'CONFIRMED' ? 'Ticket code' : 'Ticket status'}</p>
        {status === 'CONFIRMED' && ticketCode ? (
          <>
            <QRCodeSVG
              className="my-ticket-qr"
              value={ticketCode}
              size={176}
              level="M"
              marginSize={4}
              title={'Ticket QR code for ' + title}
              role="img"
            />
            <code>{ticketCode}</code>
            <button
              type="button"
              className="button button-secondary button-small"
              aria-label={'Copy code for ' + title}
              onClick={copy}
            >
              Copy code
            </button>
            <span className="my-ticket-feedback" role="status">
              {copyNotice}
            </span>
          </>
        ) : (
          <strong>
            {status === 'CONFIRMED' ? 'Code unavailable' : statusLabel}
          </strong>
        )}
      </div>
    </article>
  )
}

export default function MyTicketsPage({ request, onSessionExpired }) {
  const [tickets, setTickets] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState('')
  const [retry, setRetry] = useState(0)
  const now = useCurrentTime()

  useEffect(() => {
    let active = true
    request('/me/registrations')
      .then((records) => {
        if (active) setTickets(records)
      })
      .catch((failure) => {
        if (!active) return
        if (failure.status === 401) onSessionExpired()
        else setError(failure.message)
      })
    return () => {
      active = false
    }
  }, [request, onSessionExpired, retry])

  async function cancel(ticket) {
    setBusyId(ticket._id)
    setError('')
    setNotice('')
    try {
      const updated = await request(
        '/events/' + ticket.eventId + '/registration',
        { method: 'DELETE' },
      )
      setTickets((current) =>
        current.map((record) =>
          record._id === ticket._id
            ? {
                ...record,
                ...updated,
                event: record.event
                  ? { ...record.event, location: null }
                  : null,
              }
            : record,
        ),
      )
      setNotice('Registration cancelled.')
      return true
    } catch (failure) {
      if (failure.status === 401) onSessionExpired()
      else setError(failure.message)
      return false
    } finally {
      setBusyId('')
    }
  }

  return (
    <section className="my-tickets" aria-labelledby="my-tickets-title">
      <header className="my-tickets-heading">
        <h1 id="my-tickets-title">My Tickets</h1>
        <p>View your ticket codes and manage your event registrations.</p>
      </header>
      {notice && (
        <p className="organizer-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {tickets === null ? (
        error ? (
          <button
            className="button button-secondary"
            onClick={() => {
              setError('')
              setRetry((n) => n + 1)
            }}
          >
            Try again
          </button>
        ) : (
          <p role="status">Loading your tickets…</p>
        )
      ) : tickets.length === 0 ? (
        <div className="my-tickets-empty">
          <h2>No tickets yet</h2>
          <p>Register for a campus event to get your first ticket.</p>
          <a className="button button-primary" href="#/events">
            Explore events
          </a>
        </div>
      ) : (
        <div className="my-tickets-list">
          {tickets.map((ticket) => (
            <Ticket
              key={ticket._id}
              record={ticket}
              onCancel={cancel}
              busy={Boolean(busyId)}
              now={now}
              request={request}
              onSessionExpired={onSessionExpired}
            />
          ))}
        </div>
      )}
    </section>
  )
}
