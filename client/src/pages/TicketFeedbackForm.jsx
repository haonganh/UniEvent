import { useEffect, useRef, useState } from 'react'

export default function TicketFeedbackForm({
  eventId,
  request,
  onSessionExpired,
  onClose,
  onSubmitted,
}) {
  const rating = useRef(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    rating.current?.focus()
  }, [])

  async function submit(event) {
    event.preventDefault()
    if (sending) return
    const fields = new FormData(event.currentTarget)
    setSending(true)
    setError('')
    try {
      await request('/events/' + eventId + '/feedback', {
        method: 'POST',
        body: JSON.stringify({
          rating: Number(fields.get('rating')),
          comment: fields.get('comment'),
        }),
      })
      onSubmitted()
    } catch (failure) {
      if (failure.status === 401) onSessionExpired()
      else if (failure.code === 'FEEDBACK_ALREADY_SUBMITTED') onSubmitted()
      else setError(failure.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <form className="ticket-feedback-form" onSubmit={submit}>
      <label>
        Rating
        <select ref={rating} name="rating" defaultValue="" required disabled={sending}>
          <option value="" disabled>Select a rating</option>
          <option value="5">5 — Excellent</option>
          <option value="4">4 — Good</option>
          <option value="3">3 — Okay</option>
          <option value="2">2 — Fair</option>
          <option value="1">1 — Poor</option>
        </select>
      </label>
      <label>
        Comment (optional)
        <textarea name="comment" rows={3} maxLength={500} disabled={sending} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="my-ticket-actions">
        <button className="button button-primary button-small" disabled={sending}>
          {sending ? 'Sending…' : 'Submit feedback'}
        </button>
        <button
          className="button button-secondary button-small"
          type="button"
          onClick={onClose}
          disabled={sending}
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
