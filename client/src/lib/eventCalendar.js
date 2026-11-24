const activeStatuses = new Set(['CONFIRMED', 'CHECKED_IN'])
const encoder = new TextEncoder()

function timestamp(value) {
  if (!value) return null
  const date = new Date(value)
  if (!Number.isFinite(date.valueOf())) return null
  const year = date.getUTCFullYear()
  if (year < 1 || year > 9999) return null
  return date.toISOString().replace(/[-:]|\.\d{3}/g, '')
}

function escapeText(text) {
  return (
    text
      // eslint-disable-next-line no-control-regex -- Strip characters disallowed in iCalendar text.
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .replace(/\\/g, '\\\\')
      .replace(/\r\n|\r|\n/g, '\\n')
      .replace(/[,;]/g, '\\$&')
  )
}

function foldLine(line) {
  let result = ''
  let bytes = 0
  for (const character of line) {
    const width = encoder.encode(character).length
    if (bytes + width > 75) {
      result += '\r\n '
      bytes = 1
    }
    result += character
    bytes += width
  }
  return result
}

export function createEventCalendar(record, now = new Date()) {
  const { eventId, event, status } = record
  if (
    !activeStatuses.has(status) ||
    event?.status === 'CANCELLED' ||
    typeof eventId !== 'string' ||
    !/^[a-z\d_-]{1,64}$/i.test(eventId) ||
    typeof event?.title !== 'string' ||
    !event.title.trim()
  ) {
    return null
  }

  const start = timestamp(event.startAt)
  const end = timestamp(event.endAt)
  const created = timestamp(now)
  if (!start || !end || !created || start >= end) return null

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//UniEvent//Event Calendar//EN',
    'BEGIN:VEVENT',
    'UID:' + eventId + '@unievent.invalid',
    'DTSTAMP:' + created,
    'DTSTART:' + start,
    'DTEND:' + end,
    'SUMMARY:' + escapeText(event.title),
  ]
  if (typeof event.location === 'string' && event.location) {
    lines.push('LOCATION:' + escapeText(event.location))
  }
  lines.push('END:VEVENT', 'END:VCALENDAR')

  return {
    filename: 'unievent-' + eventId + '.ics',
    content: lines.map(foldLine).join('\r\n') + '\r\n',
  }
}
