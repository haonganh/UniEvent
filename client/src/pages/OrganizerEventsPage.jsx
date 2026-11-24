import { useEffect, useRef, useState } from 'react'
import EventForm from './EventForm'
import CheckInForm from './CheckInForm'
import AttendanceOverview from './AttendanceOverview'
import EventRegistrations from './EventRegistrations'
import './OrganizerEventsPage.css'

const startsAt = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

export default function OrganizerEventsPage({
  request,
  onSessionExpired,
  onSignOut,
}) {
  const [events, setEvents] = useState([])
  const [listError, setListError] = useState('')
  const [actionError, setActionError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [editor, setEditor] = useState(null)
  const [checkInEvent, setCheckInEvent] = useState(null)
  const [overviewEvent, setOverviewEvent] = useState(null)
  const [registrationsEvent, setRegistrationsEvent] = useState(null)
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const heading = useRef(null)
  const detailEvent = registrationsEvent || overviewEvent || checkInEvent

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
  }, [editor, checkInEvent, overviewEvent, registrationsEvent])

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
    const editing = Boolean(editor.event)
    try {
      const saved = await request(
        editing ? '/events/' + editor.event._id : '/events',
        {
          method: editing ? 'PATCH' : 'POST',
          body: JSON.stringify(payload),
        },
      )
      updateList(saved)
      setEditor(null)
      setNotice(editing ? 'Changes saved.' : 'Event published.')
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

  function openEditor(event = null) {
    setEditor({ event })
    setNotice('')
    setActionError('')
  }

  return (
    <div className="organizer-shell">
      <aside className="organizer-sidebar">
        <nav aria-label="Organizer navigation">
          <span className="organizer-sidebar-label">Organizer</span>
          {editor || detailEvent ? (
            <span className="organizer-side-link">My Events</span>
          ) : (
            <a
              className="organizer-side-link"
              href="#/organizer/events"
              aria-current="page"
            >
              My Events
            </a>
          )}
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
        <div className="organizer-heading">
          <div>
            <h1 id="organizer-title" tabIndex={-1} ref={heading}>
              {registrationsEvent
                ? 'Registrations'
                : overviewEvent
                  ? 'Event overview'
                  : checkInEvent
                    ? 'Check in attendees'
                    : editor
                      ? editor.event
                        ? 'Edit event'
                        : 'Create event'
                      : 'My Events'}
            </h1>
            <p>
              {detailEvent
                ? detailEvent.title
                : editor
                  ? 'Set the details attendees will see.'
                  : 'Manage the campus events you organize.'}
            </p>
          </div>
          {!editor && !detailEvent && (
            <button
              type="button"
              className="button button-primary"
              disabled={!!busyId || loading || !!listError}
              onClick={() => openEditor()}
            >
              <span aria-hidden="true">+</span> Create event
            </button>
          )}
        </div>

        {registrationsEvent ? (
          <EventRegistrations
            eventId={registrationsEvent._id}
            request={request}
            onSessionExpired={onSessionExpired}
            onBack={() => setRegistrationsEvent(null)}
          />
        ) : overviewEvent ? (
          <AttendanceOverview
            eventId={overviewEvent._id}
            request={request}
            onSessionExpired={onSessionExpired}
            onBack={() => setOverviewEvent(null)}
          />
        ) : checkInEvent ? (
          <CheckInForm
            eventId={checkInEvent._id}
            request={request}
            onSessionExpired={onSessionExpired}
            onBack={() => setCheckInEvent(null)}
          />
        ) : editor ? (
          <EventForm
            event={editor.event}
            onSave={save}
            onCancel={() => setEditor(null)}
            onConflict={() => {
              setEditor(null)
              refresh()
            }}
          />
        ) : (
          <>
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
            ) : events.length === 0 ? (
              <div className="organizer-panel">
                <h2>No events yet</h2>
                <p>Create an event to start accepting registrations.</p>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => openEditor()}
                >
                  Create event
                </button>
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
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event) => {
                      const hidden = event.status === 'HIDDEN'
                      return (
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
                            <span
                              className={
                                'organizer-status' +
                                (hidden ? ' is-hidden' : '')
                              }
                            >
                              {hidden ? 'Hidden' : 'Published'}
                            </span>
                          </td>
                          <td>
                            <div className="organizer-row-actions">
                              <a
                                className="button button-secondary button-small"
                                href={'#/events/' + event._id + '/questions'}
                              >
                                Q&amp;A
                              </a>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                disabled={!!busyId}
                                aria-label={'View overview for ' + event.title}
                                onClick={() => setOverviewEvent(event)}
                              >
                                Overview
                              </button>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                disabled={!!busyId}
                                aria-label={
                                  'View registrations for ' + event.title
                                }
                                onClick={() => setRegistrationsEvent(event)}
                              >
                                Registrations
                              </button>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                disabled={!!busyId}
                                aria-label={
                                  'Check in attendees for ' + event.title
                                }
                                onClick={() => setCheckInEvent(event)}
                              >
                                Check in
                              </button>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                disabled={!!busyId}
                                aria-label={'Edit ' + event.title}
                                onClick={() => openEditor(event)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                disabled={!!busyId}
                                aria-label={
                                  (hidden ? 'Publish ' : 'Hide ') + event.title
                                }
                                onClick={() => changeVisibility(event)}
                              >
                                {busyId === event._id
                                  ? 'Saving…'
                                  : hidden
                                    ? 'Publish'
                                    : 'Hide'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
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
