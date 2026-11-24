import { useEffect, useRef } from 'react'

export default function CancelEventForm({ title, busy, onSubmit, onClose }) {
  const reasonField = useRef(null)

  useEffect(() => {
    reasonField.current?.focus()
  }, [])

  return (
    <form
      className="organizer-cancel-form"
      aria-labelledby="cancel-event-heading"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) onSubmit(reasonField.current.value.trim())
      }}
    >
      <h2 id="cancel-event-heading">Cancel event?</h2>
      <p>
        Cancelling <strong>{title}</strong> invalidates all its tickets.
        Attendees will see the cancellation in My Tickets. This cannot be undone.
      </p>
      <label>
        Reason for attendees (optional)
        <textarea
          ref={reasonField}
          rows={3}
          maxLength={300}
          disabled={busy}
        />
      </label>
      <div className="organizer-cancel-form-actions">
        <button type="button" className="button button-secondary" onClick={onClose} disabled={busy}>
          Keep event
        </button>
        <button type="submit" className="button organizer-cancel-submit" disabled={busy}>
          {busy ? 'Cancelling...' : 'Confirm cancellation'}
        </button>
      </div>
    </form>
  )
}
