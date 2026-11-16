import { useRef, useState } from 'react'

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

export default function CheckInForm({
  eventId,
  request,
  onSessionExpired,
  onBack,
}) {
  const [ticketCode, setTicketCode] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const input = useRef(null)

  async function submit(event) {
    event.preventDefault()
    if (!ticketCode.trim() || submitting) return
    setSubmitting(true)
    setResult(null)
    setError('')
    try {
      const checkIn = await request('/events/' + eventId + '/checkins', {
        method: 'POST',
        body: JSON.stringify({ ticketCode }),
      })
      setResult(checkIn)
      setTicketCode('')
    } catch (error) {
      if (error.status === 401) onSessionExpired()
      else setError(error.message)
    } finally {
      setSubmitting(false)
      input.current?.focus()
    }
  }

  return (
    <form className="organizer-panel check-in-form" onSubmit={submit}>
      <p id="check-in-hint">
        Ask the attendee for the code shown in My Tickets.
      </p>
      <label className="organizer-field" htmlFor="check-in-code">
        Ticket code
        <input
          id="check-in-code"
          ref={input}
          value={ticketCode}
          onChange={(event) => setTicketCode(event.target.value)}
          placeholder="AB12-CD34-EF56-7890"
          aria-describedby="check-in-hint"
          autoComplete="off"
          spellCheck={false}
          maxLength={64}
          readOnly={submitting}
          required
        />
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className="organizer-notice check-in-result" role="status">
          <strong>Checked in successfully</strong>
          <div>
            {result.attendeeName} ·{' '}
            <time dateTime={result.checkedInAt}>
              {timeFormat.format(new Date(result.checkedInAt))}
            </time>
          </div>
        </div>
      )}
      <div className="organizer-form-actions">
        <button
          type="button"
          className="button button-secondary"
          onClick={onBack}
          disabled={submitting}
        >
          Back to My Events
        </button>
        <button
          type="submit"
          className="button button-primary"
          disabled={submitting || !ticketCode.trim()}
        >
          {submitting ? 'Checking in…' : 'Check in'}
        </button>
      </div>
    </form>
  )
}
