import { useEffect, useState } from 'react'

export default function EventFeedback({ eventId, request, onSessionExpired }) {
  const [feedback, setFeedback] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    request('/events/' + eventId + '/feedback')
      .then((data) => {
        if (active) setFeedback(data)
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

  return (
    <section className="organizer-panel" aria-labelledby="event-feedback-heading">
      <h2 id="event-feedback-heading">Event feedback</h2>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => {
              setError('')
              setAttempt((value) => value + 1)
            }}
          >
            Try again
          </button>
        </>
      ) : feedback === null ? (
        <p role="status">Loading feedback…</p>
      ) : feedback.count === 0 ? (
        <p>No feedback yet. Checked-in attendees can respond after the event ends.</p>
      ) : (
        <>
          <dl className="attendance-metrics">
            <div>
              <dt>Average rating</dt>
              <dd>{feedback.average.toFixed(1)} / 5</dd>
            </div>
            <div>
              <dt>Responses</dt>
              <dd>{feedback.count}</dd>
            </div>
          </dl>
          {feedback.comments.length > 0 ? (
            <>
              <h3>Recent comments</h3>
              <ul className="event-feedback-comments">
                {feedback.comments.map(({ submittedAt, rating, comment }, index) => (
                  <li key={submittedAt + ':' + index}>
                    <strong>{rating} / 5</strong>
                    <p>{comment}</p>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>No written comments yet.</p>
          )}
        </>
      )}
    </section>
  )
}
