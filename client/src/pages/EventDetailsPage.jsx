import { useEffect, useState } from 'react'
import { apiRequest } from '../lib/api'
import { useCurrentTime } from '../hooks/useCurrentTime'
import './EventDetailsPage.css'

const scheduleFormat = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'long',
  timeStyle: 'short',
})
const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric' })
const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'long' })

function EventTime({ value }) {
  const date = new Date(value)
  if (!value || !Number.isFinite(date.getTime())) return 'To be announced'
  return <time dateTime={value}>{scheduleFormat.format(date)}</time>
}

export default function EventDetailsPage({ eventId, auth, onSignIn }) {
  const [event, setEvent] = useState(null)
  const [error, setError] = useState(null)
  const [retry, setRetry] = useState(0)
  const [booking, setBooking] = useState(false)
  const [bookedBy, setBookedBy] = useState(null)
  const [bookingError, setBookingError] = useState('')
  const now = useCurrentTime()

  useEffect(() => {
    let active = true
    apiRequest('/events/' + encodeURIComponent(eventId))
      .then((data) => {
        if (active) setEvent(data)
      })
      .catch((failure) => {
        if (active) setError(failure)
      })
    return () => {
      active = false
    }
  }, [eventId, retry])

  useEffect(() => {
    if (event) document.title = event.title + ' | UniEvent'
  }, [event])

  const online = event?.mode === 'ONLINE'
  const available = event
    ? Math.max(0, event.capacity - (event.reservedCount ?? 0))
    : 0
  const starts = event?.startAt ? new Date(event.startAt) : null
  const showDate = starts && Number.isFinite(starts.getTime())
  const registrationOpen =
    Date.parse(event?.registrationDeadline) > now &&
    Date.parse(event?.startAt) > now
  const booked = Boolean(bookedBy && bookedBy === auth.user?.id)

  async function register() {
    if (booking || booked) return
    setBooking(true)
    setBookingError('')
    try {
      await auth.request('/events/' + eventId + '/registrations', {
        method: 'POST',
      })
      setBookedBy(auth.user.id)
      setEvent((current) => ({
        ...current,
        reservedCount: (current.reservedCount ?? 0) + 1,
      }))
    } catch (failure) {
      if (failure.status === 401) auth.expireSession()
      else setBookingError(failure.message)
    } finally {
      setBooking(false)
    }
  }

  return (
    <section className="event-view">
      <a className="back-link event-view-back" href="#/events">
        <span aria-hidden="true">‹</span> Back to events
      </a>

      {error ? (
        <div className="event-view-state">
          <h1>
            {error.status === 404
              ? 'Event unavailable'
              : 'Unable to load event'}
          </h1>
          <p role="alert">
            {error.status === 404
              ? 'This event is no longer listed. Browse events to find another.'
              : error.message}
          </p>
          {error.status !== 404 && (
            <button
              className="button button-secondary"
              onClick={() => {
                setError(null)
                setRetry((n) => n + 1)
              }}
            >
              Try again
            </button>
          )}
        </div>
      ) : event ? (
        <>
          <header
            className={
              'event-view-banner' + (online ? ' event-view-banner-online' : '')
            }
          >
            <div className="event-view-name">
              <p className="event-mode">{online ? 'Online' : 'On campus'}</p>
              <h1>{event.title}</h1>
              {event.organizerName && (
                <p className="event-view-organizer">
                  Organized by {event.organizerName}
                </p>
              )}
            </div>
            {showDate && (
              <div className="event-view-date" aria-hidden="true">
                <strong>{dayFormat.format(starts)}</strong>
                <span>{monthFormat.format(starts)}</span>
              </div>
            )}
          </header>
          <div className="event-view-layout">
            <div className="event-view-main">
              <h2>About this event</h2>
              <p className="event-view-description">{event.description}</p>
              <dl className="event-view-facts">
                <div>
                  <dt>Starts</dt>
                  <dd>
                    <EventTime value={event.startAt} />
                  </dd>
                </div>
                <div>
                  <dt>Ends</dt>
                  <dd>
                    <EventTime value={event.endAt} />
                  </dd>
                </div>
                <div>
                  <dt>{online ? 'Joining information' : 'Venue'}</dt>
                  <dd>{event.location}</dd>
                </div>
              </dl>
              <p className="event-view-muted">
                Times are shown in your local time zone.
              </p>
            </div>
            <aside
              className="event-view-registration"
              aria-labelledby="event-registration-title"
            >
              <h2 id="event-registration-title">Registration</h2>
              <p className="event-view-availability">
                <strong>{available}</strong>{' '}
                {available === 1 ? 'place available' : 'places available'}
              </p>
              <p className="event-view-muted">Capacity: {event.capacity}</p>
              <dl className="event-view-deadline">
                <dt>Registration deadline</dt>
                <dd>
                  <EventTime value={event.registrationDeadline} />
                </dd>
              </dl>
              <div className="event-view-register-actions">
                {booked ? (
                  <p role="status">Registration confirmed.</p>
                ) : !registrationOpen ? (
                  <p>Registration is closed.</p>
                ) : available === 0 ? (
                  <p>This event is full.</p>
                ) : auth.checking ? (
                  <p role="status">Checking session…</p>
                ) : !auth.user ? (
                  <a
                    className="button button-primary"
                    href="#/sign-in"
                    onClick={onSignIn}
                  >
                    Sign in to register
                  </a>
                ) : auth.user.role === 'ATTENDEE' ? (
                  <button
                    className="button button-primary"
                    type="button"
                    disabled={booking}
                    onClick={register}
                  >
                    {booking ? 'Registering…' : 'Register for event'}
                  </button>
                ) : (
                  <p>Only attendees can register.</p>
                )}
                {bookingError && (
                  <p className="form-error" role="alert">
                    {bookingError}
                  </p>
                )}
                {auth.user?.role === 'ATTENDEE' && (
                  <a href="#/my-tickets">View My Tickets</a>
                )}
              </div>
            </aside>
          </div>
        </>
      ) : (
        <p className="event-view-state" role="status">
          Loading event details…
        </p>
      )}
    </section>
  )
}
