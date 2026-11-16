import { useEffect, useState } from 'react'

export default function AttendanceOverview({
  eventId,
  request,
  onSessionExpired,
  onBack,
}) {
  const [stats, setStats] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    request('/events/' + eventId + '/stats')
      .then((data) => {
        if (active) setStats(data)
      })
      .catch((failure) => {
        if (!active) return
        if (failure.status === 401) onSessionExpired()
        else setError(failure.message)
      })
    return () => {
      active = false
    }
  }, [eventId, request, onSessionExpired, attempt])

  function refresh() {
    setError('')
    setAttempt((value) => value + 1)
  }

  return (
    <div className="attendance-overview">
      <div className="attendance-actions">
        <button
          type="button"
          className="button button-secondary"
          onClick={onBack}
        >
          Back to My Events
        </button>
      </div>
      <section
        className="organizer-panel attendance-panel"
        aria-labelledby="attendance-heading"
      >
        <h2 id="attendance-heading">Attendance</h2>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              type="button"
              className="button button-secondary"
              onClick={refresh}
            >
              Try again
            </button>
          </>
        ) : stats ? (
          <>
            <dl className="attendance-metrics">
              <div>
                <dt>Active registrations</dt>
                <dd>{stats.activeRegistrations}</dd>
              </div>
              <div>
                <dt>Checked in</dt>
                <dd>{stats.checkedIn}</dd>
              </div>
              <div>
                <dt>Attendance rate</dt>
                <dd>{stats.attendanceRate}%</dd>
              </div>
            </dl>
            <progress
              className="attendance-progress"
              aria-label="Attendance rate"
              value={stats.attendanceRate}
              max={100}
            />
            <p className="attendance-caption">
              {stats.activeRegistrations
                ? 'Checked-in attendees as a share of active registrations.'
                : 'No active registrations yet.'}
            </p>
          </>
        ) : (
          <p role="status">Loading attendance statistics…</p>
        )}
      </section>
    </div>
  )
}
