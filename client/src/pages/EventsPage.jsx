import { useEffect, useState } from 'react'
import { apiRequest } from '../lib/api'

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
})
function formatDate(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date to be announced'
    : `${dateFormat.format(date)} at ${timeFormat.format(date)}`
}
export default function EventsPage({ search, setSearch }) {
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    apiRequest('/events')
      .then((data) => {
        if (!Array.isArray(data))
          throw new Error('Unable to load events. Please try again.')
        if (active) setEvents(data)
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [retry])
  const visibleEvents = events.filter((event) =>
    event.title.toLowerCase().includes(search.trim().toLowerCase()),
  )
  return (
    <section className="events-page" aria-labelledby="events-title">
      <div className="events-heading">
        <div>
          <h1 id="events-title">
            Make a little room
            <br />
            for something new.
          </h1>
          <p>Discover workshops and events across your campus.</p>
        </div>
        <span className="events-heading-art" aria-hidden="true">
          ✳
        </span>
      </div>
      <div className="events-toolbar">
        <h2>Explore events</h2>
        <div className="search-field">
          <label className="sr-only" htmlFor="event-search">
            Search events
          </label>
          <span aria-hidden="true">⌕</span>
          <input
            id="event-search"
            type="search"
            placeholder="Search events"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>
      {loading && (
        <p className="empty-state" role="status">
          Loading campus events…
        </p>
      )}
      {!loading && error && (
        <div className="empty-state">
          <p role="alert">{error}</p>
          <button
            className="button button-secondary"
            onClick={() => {
              setError('')
              setLoading(true)
              setRetry((value) => value + 1)
            }}
          >
            Try again
          </button>
        </div>
      )}
      {!loading && !error && visibleEvents.length === 0 && (
        <div className="empty-state">
          <h3>{search ? 'No matching events.' : 'The calendar is open.'}</h3>
          <p>
            {search
              ? 'Try another event name.'
              : 'New campus events will appear here when they are published.'}
          </p>
          {search && (
            <button
              className="button button-secondary"
              onClick={() => setSearch('')}
            >
              Clear search
            </button>
          )}
        </div>
      )}
      {!loading && !error && visibleEvents.length > 0 && (
        <div className="event-grid">
          {visibleEvents.map((event) => (
            <article className="event-card" key={event._id}>
              <div
                className={`event-art ${event.mode === 'ONLINE' ? 'event-art-online' : ''}`}
                aria-hidden="true"
              >
                <span className="event-art-symbol">
                  {event.mode === 'ONLINE' ? '↗' : '✳'}
                </span>
                <span>UniEvent / Campus calendar</span>
              </div>
              <div className="event-content">
                <span className="event-mode">
                  {event.mode === 'ONLINE' ? 'Online' : 'On campus'}
                </span>
                <h3>
                  <a
                    className="event-card-title"
                    href={'#/events/' + event._id}
                  >
                    {event.title}
                  </a>
                </h3>
                <p className="event-description">{event.description}</p>
                <dl className="event-details">
                  <div>
                    <dt>When</dt>
                    <dd>{formatDate(event.startAt)}</dd>
                  </div>
                  <div>
                    <dt>Where</dt>
                    <dd>{event.location}</dd>
                  </div>
                </dl>
                <p className="event-capacity">
                  {Math.max(0, event.capacity - (event.reservedCount || 0))}{' '}
                  places available
                </p>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
