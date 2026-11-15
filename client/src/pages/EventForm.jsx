import { useState } from 'react'

const dateFields = ['startAt', 'endAt', 'registrationDeadline']
const localDateTime = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

function toLocalInput(value) {
  return value ? localDateTime.format(new Date(value)).replace(' ', 'T') : ''
}

function initialValues(event) {
  return {
    title: event?.title ?? '',
    description: event?.description ?? '',
    mode: event?.mode ?? 'OFFLINE',
    location: event?.location ?? '',
    capacity: event?.capacity?.toString() ?? '',
    startAt: toLocalInput(event?.startAt),
    endAt: toLocalInput(event?.endAt),
    registrationDeadline: toLocalInput(event?.registrationDeadline),
  }
}

export default function EventForm({ event, onSave, onCancel, onConflict }) {
  const [initial] = useState(() => initialValues(event))
  const [values, setValues] = useState(initial)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [saving, setSaving] = useState(false)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const locationLabel =
    values.mode === 'ONLINE' ? 'Meeting link or joining instructions' : 'Venue'

  function change({ target: { name, value } }) {
    setValues((previous) => ({ ...previous, [name]: value }))
    setError('')
  }

  async function submit(submitEvent) {
    submitEvent.preventDefault()
    if (saving || conflict) return

    const data = {
      ...values,
      title: values.title.trim(),
      description: values.description.trim(),
      location: values.location.trim(),
      capacity: Number(values.capacity),
    }
    const dateValues = {}
    for (const key of dateFields) {
      if (event && values[key] === initial[key]) {
        dateValues[key] = new Date(event[key])
      } else {
        const date = new Date(values[key])
        if (
          !Number.isFinite(date.getTime()) ||
          toLocalInput(date) !== values[key]
        ) {
          setError('Enter valid dates and times in your local time zone.')
          return
        }
        dateValues[key] = date
      }
      data[key] = dateValues[key].toISOString()
    }

    if (!data.title || !data.description || !data.location) {
      setError('Enter a title, description, and location.')
      return
    }
    if (!Number.isSafeInteger(data.capacity) || data.capacity < 1) {
      setError('Enter a positive whole number for capacity.')
      return
    }
    if (event && data.capacity < event.reservedCount) {
      setError('Capacity cannot be lower than the number of reservations.')
      return
    }
    if (
      dateValues.endAt <= dateValues.startAt ||
      dateValues.registrationDeadline > dateValues.startAt
    ) {
      setError(
        'End time must be after the start time, and registration must close by the start time.',
      )
      return
    }

    const payload = event
      ? Object.fromEntries(
          Object.entries(data).filter(([key]) => values[key] !== initial[key]),
        )
      : data
    if (event && !Object.keys(payload).length) {
      setError('Change at least one field before saving.')
      return
    }

    setSaving(true)
    setError('')
    try {
      await onSave(payload)
    } catch (err) {
      setError(err.message)
      if (err.status === 409) setConflict(true)
    } finally {
      setSaving(false)
    }
  }

  function field(name, label, type = 'text', options = {}) {
    return (
      <label className="organizer-field">
        <span>{label}</span>
        <input
          name={name}
          type={type}
          value={values[name]}
          onChange={change}
          required
          {...options}
        />
      </label>
    )
  }

  return (
    <form className="organizer-form" onSubmit={submit} aria-busy={saving}>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {conflict && (
        <button
          type="button"
          className="button button-secondary"
          onClick={onConflict}
        >
          Back to My Events and reload
        </button>
      )}
      <fieldset disabled={saving || conflict}>
        <legend>Event details</legend>
        {field('title', 'Event title')}
        <label className="organizer-field">
          <span>Description</span>
          <textarea
            name="description"
            value={values.description}
            onChange={change}
            rows={4}
            required
          />
        </label>
        <div className="organizer-field-row">
          <label className="organizer-field">
            <span>Format</span>
            <select name="mode" value={values.mode} onChange={change}>
              <option value="OFFLINE">In person</option>
              <option value="ONLINE">Online</option>
            </select>
          </label>
          {field('capacity', 'Capacity', 'number', {
            min: Math.max(1, event?.reservedCount ?? 0),
            step: 1,
          })}
        </div>
        {field('location', locationLabel)}
      </fieldset>
      <fieldset disabled={saving || conflict}>
        <legend>Schedule</legend>
        <p className="organizer-muted">
          Times use your device's time zone ({timeZone}).
        </p>
        <div className="organizer-field-row">
          {field('startAt', 'Starts', 'datetime-local')}
          {field('endAt', 'Ends', 'datetime-local')}
        </div>
        {field('registrationDeadline', 'Registration closes', 'datetime-local')}
      </fieldset>
      <div className="organizer-form-actions">
        <button
          type="button"
          className="button button-secondary"
          onClick={onCancel}
          disabled={saving}
        >
          Cancel
        </button>
        <button className="button button-primary" disabled={saving || conflict}>
          {saving ? 'Saving…' : event ? 'Save changes' : 'Publish event'}
        </button>
      </div>
    </form>
  )
}
