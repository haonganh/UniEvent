import { useEffect, useState } from 'react'

const statuses = {
  CONFIRMED: 'Confirmed',
  CHECKED_IN: 'Checked in',
  CANCELLED: 'Cancelled',
}

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function RegistrationTime({ value }) {
  if (!value) return <span className="organizer-muted">—</span>
  return <time dateTime={value}>{dateFormat.format(new Date(value))}</time>
}

export default function EventRegistrations({
  eventId,
  request,
  onSessionExpired,
  onBack,
}) {
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const loading = !result && !error

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ page: String(page) })
    if (search) params.set('q', search)
    if (status) params.set('status', status)
    request('/events/' + eventId + '/registrations?' + params, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setResult(data)
      })
      .catch((failure) => {
        if (controller.signal.aborted) return
        if (failure.status === 401) onSessionExpired()
        else setError(failure.message)
      })
    return () => controller.abort()
  }, [eventId, request, onSessionExpired, search, status, page, attempt])

  function reload(targetPage) {
    setResult(null)
    setError('')
    setPage(targetPage)
    setAttempt((value) => value + 1)
  }

  function submitSearch(event) {
    event.preventDefault()
    setSearch(draft.trim())
    reload(1)
  }

  return (
    <div className="event-registrations">
      <button
        type="button"
        className="button button-secondary"
        onClick={onBack}
      >
        Back to My Events
      </button>
      <form className="event-registration-filters" onSubmit={submitSearch}>
        <label className="organizer-field">
          Name or email
          <input
            type="search"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={100}
          />
        </label>
        <button type="submit" className="button button-secondary">
          Search
        </button>
        <label className="organizer-field">
          Status
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value)
              reload(1)
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(statuses).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </form>

      {loading && (
        <p className="organizer-panel" role="status">
          Loading registrations…
        </p>
      )}
      {error && (
        <div className="organizer-panel">
          <p className="form-error" role="alert">
            {error}
          </p>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => reload(page)}
          >
            Try again
          </button>
        </div>
      )}
      {result && (
        <>
          {result.registrations.length ? (
            <div
              className="organizer-table-wrap"
              role="region"
              aria-label="Registration list"
              tabIndex={0}
            >
              <table
                className="organizer-table event-registration-table"
                aria-label="Event registrations"
              >
                <thead>
                  <tr>
                    <th scope="col">Attendee</th>
                    <th scope="col">Status</th>
                    <th scope="col">Registered at</th>
                    <th scope="col">Checked in at</th>
                  </tr>
                </thead>
                <tbody>
                  {result.registrations.map((registration) => (
                    <tr key={registration._id}>
                      <th scope="row">
                        {registration.name}
                        {registration.email && (
                          <small>{registration.email}</small>
                        )}
                      </th>
                      <td>
                        <span
                          className={
                            'organizer-status registration-status-' +
                            registration.status.toLowerCase()
                          }
                        >
                          {statuses[registration.status]}
                        </span>
                      </td>
                      <td>
                        <RegistrationTime value={registration.registeredAt} />
                      </td>
                      <td>
                        <RegistrationTime value={registration.checkedInAt} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="organizer-panel" role="status">
              {search || status
                ? 'No registrations match your search or filter.'
                : 'No registrations on this page.'}
            </p>
          )}
          {(page > 1 || result.hasNextPage) && (
            <nav
              className="event-registration-pagination"
              aria-label="Registration pages"
            >
              <button
                type="button"
                className="button button-secondary"
                disabled={page === 1}
                onClick={() => reload(page - 1)}
              >
                Previous
              </button>
              <span aria-live="polite">Page {page}</span>
              <button
                type="button"
                className="button button-secondary"
                disabled={!result.hasNextPage}
                onClick={() => reload(page + 1)}
              >
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
