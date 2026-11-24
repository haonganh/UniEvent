import { useEffect, useRef, useState } from 'react'
import EventForm from './EventForm'
import CheckInForm from './CheckInForm'
import AttendanceOverview from './AttendanceOverview'
import EventRegistrations from './EventRegistrations'
import QuestionsPage from './QuestionsPage'
import EventFeedback from './EventFeedback'
import CancelEventForm from './CancelEventForm'
import { useCurrentTime } from '../hooks/useCurrentTime'
import './OrganizerEventsPage.css'

const startsAt = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
})
const eventsPath = '#/organizer/events'
const eventSections = [
  ['overview', 'Overview'],
  ['registrations', 'Registrations'],
  ['check-in', 'Check in'],
  ['questions', 'Q&A'],
  ['feedback', 'Feedback'],
]

function eventPath(eventId, section) {
  return eventsPath + '/' + eventId + '/' + section
}

function EventStatus({ status = 'PUBLISHED' }) {
  const labels = { HIDDEN: 'Hidden', CANCELLED: 'Cancelled', PUBLISHED: 'Published' }
  return (
    <span className={'organizer-status is-' + status.toLowerCase()}>
      {labels[status]}
    </span>
  )
}

function EventActions({ event, busy, onEdit, onVisibilityChange, onCancelEvent }) {
  const disclosure = useRef(null)
  const summary = useRef(null)

  function close() {
    disclosure.current.open = false
  }

  return (
    <details
      className="organizer-event-actions"
      ref={disclosure}
      onBlur={(interaction) => {
        if (!interaction.currentTarget.contains(interaction.relatedTarget))
          close()
      }}
      onKeyDown={(interaction) => {
        if (interaction.key === 'Escape' && interaction.currentTarget.open) {
          interaction.preventDefault()
          close()
          summary.current.focus()
        }
      }}
    >
      <summary
        ref={summary}
        className="button button-secondary"
        aria-label="Event actions"
      >
        ⋯
      </summary>
      <div className="organizer-event-action-list">
        <a href={eventPath(event._id, 'edit')} onClick={onEdit}>
          Edit event
        </a>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            close()
            summary.current.focus()
            onVisibilityChange(event)
          }}
        >
          {event.status === 'HIDDEN' ? 'Publish event' : 'Hide event'}
        </button>
        {onCancelEvent && (
          <button
            className="organizer-cancel-action"
            type="button"
            disabled={busy}
            onClick={() => {
              close()
              onCancelEvent()
            }}
          >
            Cancel event
          </button>
        )}
      </div>
    </details>
  )
}

export default function OrganizerEventsPage({
  eventId,
  accessToken,
  view = 'overview',
  request,
  onSessionExpired,
  onSignOut,
}) {
  const [events, setEvents] = useState([])
  const [listError, setListError] = useState('')
  const [actionError, setActionError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const [cancellingId, setCancellingId] = useState(null)
  const now = useCurrentTime()
  const heading = useRef(null)
  const detailEvent = events.find((event) => event._id === eventId)
  const creating = view === 'create'
  const isCancelled = detailEvent?.status === 'CANCELLED'
  const editing = view === 'edit' && !isCancelled
  const canCancelEvent = !isCancelled && Date.parse(detailEvent?.startAt) > now
  const confirmingCancellation = canCancelEvent && cancellingId === eventId
  const activityClosed = isCancelled && ['check-in', 'questions'].includes(view)
  const selectedView = isCancelled && (view === 'edit' || activityClosed)
    ? 'overview'
    : view
  const availableSections = isCancelled
    ? eventSections.filter(([section]) => section !== 'questions' && section !== 'check-in')
    : eventSections
  const showingList = !eventId && !creating

  useEffect(() => {
    let active = true
    request('/organizer/events')
      .then((data) => {
        if (active) setEvents(data)
      })
      .catch((error) => {
        if (!active) return
        if (error.status === 401) onSessionExpired()
        else setListError(error.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [request, reload, onSessionExpired])

  useEffect(() => {
    heading.current?.focus()
  }, [eventId, view])

  function refresh() {
    setLoading(true)
    setListError('')
    setActionError('')
    setReload((count) => count + 1)
  }

  function updateList(saved) {
    setEvents((current) =>
      [...current.filter((event) => event._id !== saved._id), saved].sort(
        (a, b) =>
          new Date(a.startAt) - new Date(b.startAt) ||
          a._id.localeCompare(b._id),
      ),
    )
  }

  async function save(payload) {
    const editingPath = window.location.hash
    try {
      const saved = await request(editing ? '/events/' + eventId : '/events', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      })
      updateList(saved)
      if (window.location.hash === editingPath) {
        window.location.hash = editing
          ? eventPath(eventId, 'overview')
          : eventsPath
        setNotice(editing ? 'Changes saved.' : 'Event published.')
      }
    } catch (error) {
      if (error.status === 401) onSessionExpired()
      else throw error
    }
  }

  async function changeVisibility(event) {
    const status = event.status === 'HIDDEN' ? 'PUBLISHED' : 'HIDDEN'
    setBusyId(event._id)
    setActionError('')
    setNotice('')
    try {
      const saved = await request('/events/' + event._id, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      updateList(saved)
      setNotice(
        status === 'HIDDEN'
          ? 'Event hidden from the public list.'
          : 'Event published.',
      )
    } catch (error) {
      if (error.status === 401) onSessionExpired()
      else setActionError(error.message)
    } finally {
      setBusyId(null)
    }
  }

  function startCancellation() {
    clearFeedback()
    setCancellingId(eventId)
  }

  async function cancelEvent(reason) {
    setBusyId(eventId)
    setActionError('')
    setNotice('')
    try {
      const saved = await request('/events/' + eventId + '/cancellation', {
        method: 'POST',
        body: JSON.stringify({ reason }),
      })
      updateList(saved)
      setCancellingId(null)
      setNotice('Event cancelled. Attendees can see the update in My Tickets.')
      heading.current?.focus()
    } catch (error) {
      if (error.status === 401) onSessionExpired()
      else setActionError(error.message)
    } finally {
      setBusyId(null)
    }
  }

  function clearFeedback() {
    setCancellingId(null)
    setNotice('')
    setActionError('')
  }

  return (
    <div className="organizer-shell">
      <aside className="organizer-sidebar">
        <nav aria-label="Organizer navigation">
          <span className="organizer-sidebar-label">Organizer</span>
          <a
            className="organizer-side-link"
            href={eventsPath}
            aria-current={showingList ? 'page' : undefined}
            onClick={clearFeedback}
          >
            My Events
          </a>
        </nav>
        <button
          type="button"
          className="organizer-side-signout"
          onClick={onSignOut}
        >
          Sign out
        </button>
      </aside>

      <section className="organizer-content" aria-labelledby="organizer-title">
        {!showingList && (
          <a
            className="organizer-back-link"
            href={eventsPath}
            onClick={clearFeedback}
          >
            Back to My Events
          </a>
        )}
        <div className="organizer-heading">
          <div>
            <h1 id="organizer-title" tabIndex={-1} ref={heading}>
              {creating
                ? 'Create event'
                : editing
                  ? 'Edit event'
                  : (detailEvent?.title ??
                    (eventId ? 'Manage event' : 'My Events'))}
            </h1>
            {detailEvent && !editing ? (
              <EventStatus status={detailEvent.status} />
            ) : (
              <p>
                {creating || editing
                  ? 'Set the details attendees will see.'
                  : showingList
                    ? 'Manage the campus events you organize.'
                    : detailEvent?.title}
              </p>
            )}
          </div>
          {showingList && !loading && !listError && (
            <a
              href={eventsPath + '/new'}
              className="button button-primary"
              onClick={clearFeedback}
            >
              <span aria-hidden="true">+</span> Create event
            </a>
          )}
          {detailEvent && !editing && !isCancelled && !confirmingCancellation && (
            <EventActions
              key={eventId + view}
              event={detailEvent}
              busy={!!busyId}
              onEdit={clearFeedback}
              onVisibilityChange={changeVisibility}
              onCancelEvent={canCancelEvent ? startCancellation : undefined}
            />
          )}
        </div>

        {notice && (
          <p className="organizer-notice" role="status">
            {notice}
          </p>
        )}
        {actionError && (
          <p className="form-error" role="alert">
            {actionError}
          </p>
        )}
        {confirmingCancellation && (
          <CancelEventForm
            key={eventId}
            title={detailEvent.title}
            busy={Boolean(busyId)}
            onSubmit={cancelEvent}
            onClose={() => {
              setCancellingId(null)
              setActionError('')
              heading.current?.focus()
            }}
          />
        )}
        {isCancelled && (
          <div className="organizer-cancellation-message">
            <p>Registration and check-in are closed.</p>
            {detailEvent.cancellationReason && <p>{detailEvent.cancellationReason}</p>}
          </div>
        )}
        {creating || (editing && detailEvent) ? (
          <EventForm
            key={eventId ?? 'new'}
            event={editing ? detailEvent : null}
            onSave={save}
            onCancel={() => {
              window.location.hash = editing
                ? eventPath(eventId, 'overview')
                : eventsPath
            }}
            onConflict={() => {
              window.location.hash = editing
                ? eventPath(eventId, 'overview')
                : eventsPath
              refresh()
            }}
          />
        ) : detailEvent ? (
          <>
            <nav className="organizer-event-nav" aria-label="Manage event">
              {availableSections.map(([id, label]) => (
                <a
                  key={id}
                  href={eventPath(eventId, id)}
                  aria-current={selectedView === id ? 'page' : undefined}
                >
                  {label}
                </a>
              ))}
            </nav>
            {view === 'registrations' && (
              <EventRegistrations
                key={eventId}
                eventId={eventId}
                request={request}
                onSessionExpired={onSessionExpired}
              />
            )}
            {selectedView === 'overview' && (
              <AttendanceOverview
                key={eventId}
                eventId={eventId}
                request={request}
                onSessionExpired={onSessionExpired}
              />
            )}
            {!isCancelled && view === 'check-in' && (
              <CheckInForm
                key={eventId}
                eventId={eventId}
                request={request}
                onSessionExpired={onSessionExpired}
              />
            )}
            {view === 'feedback' && (
              <EventFeedback
                key={eventId}
                eventId={eventId}
                request={request}
                onSessionExpired={onSessionExpired}
              />
            )}
            {!isCancelled && view === 'questions' && (
              <QuestionsPage
                key={eventId}
                eventId={eventId}
                accessToken={accessToken}
                request={request}
                onSessionExpired={onSessionExpired}
                organizer
                embedded
              />
            )}
          </>
        ) : (
          <>
            {loading ? (
              <p className="organizer-panel" role="status">
                Loading your events…
              </p>
            ) : listError ? (
              <div className="organizer-panel">
                <p role="alert">{listError}</p>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={refresh}
                >
                  Try again
                </button>
              </div>
            ) : eventId ? (
              <p className="organizer-panel" role="status">
                This event is unavailable in My Events.
              </p>
            ) : events.length === 0 ? (
              <div className="organizer-panel">
                <h2>No events yet</h2>
                <p>Create an event to start accepting registrations.</p>
              </div>
            ) : (
              <div
                className="organizer-table-wrap"
                role="region"
                aria-label="Your events"
                tabIndex={0}
              >
                <table className="organizer-table">
                  <thead>
                    <tr>
                      <th scope="col">Event</th>
                      <th scope="col">Starts</th>
                      <th scope="col">Registered / capacity</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="organizer-manage-cell">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event) => (
                      <tr key={event._id}>
                        <th scope="row">
                          <strong>{event.title}</strong>
                          <small>
                            {event.mode === 'ONLINE' ? 'Online' : 'In person'}
                          </small>
                        </th>
                        <td>
                          <time dateTime={event.startAt}>
                            {startsAt.format(new Date(event.startAt))}
                          </time>
                        </td>
                        <td className="organizer-count">
                          {event.reservedCount ?? 0} / {event.capacity}
                        </td>
                        <td>
                          <EventStatus status={event.status} />
                        </td>
                        <td className="organizer-manage-cell">
                          <a
                            className="button button-secondary button-small"
                            href={eventPath(event._id, 'overview')}
                            aria-label={'Manage ' + event.title}
                            onClick={clearFeedback}
                          >
                            Manage
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
