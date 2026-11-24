import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEventCalendar } from '../src/lib/eventCalendar.js'

const record = {
  eventId: '607f191e810c19729de860ea',
  status: 'CONFIRMED',
  ticketCode: '0000-AAAA-1111-BBBB',
  event: {
    title:
      'Hội thảo, kỹ năng; ' + 'Tiếng Việt 🌏 '.repeat(7) + '\nBEGIN:VALARM',
    location: 'Hà Nội\\Phòng A',
    startAt: '2027-03-08T09:00:00+07:00',
    endAt: '2027-03-08T10:30:00+07:00',
  },
}

test('creates a UTF-8 calendar with UTC times and safe, foldable text', () => {
  const file = createEventCalendar(record, new Date('2027-01-01T00:00:00Z'))
  assert.equal(file.filename, 'unievent-607f191e810c19729de860ea.ics')
  assert.ok(file.content.endsWith('END:VCALENDAR\r\n'))
  assert.ok(
    file.content.split('\r\n').every((line) => Buffer.byteLength(line) <= 75),
  )
  assert.ok(file.content.includes('\r\n '))

  const lines = file.content.replace(/\r\n /g, '').split('\r\n')
  assert.ok(lines.includes('UID:607f191e810c19729de860ea@unievent.invalid'))
  assert.ok(lines.includes('DTSTAMP:20270101T000000Z'))
  assert.ok(lines.includes('DTSTART:20270308T020000Z'))
  assert.ok(lines.includes('DTEND:20270308T033000Z'))
  assert.ok(
    lines.includes(
      'SUMMARY:Hội thảo\\, kỹ năng\\; ' +
        'Tiếng Việt 🌏 '.repeat(7) +
        '\\nBEGIN:VALARM',
    ),
  )
  assert.ok(lines.includes('LOCATION:Hà Nội\\\\Phòng A'))
  assert.ok(!lines.includes('BEGIN:VALARM'))
  assert.ok(!file.content.includes(record.ticketCode))
})

test('only active tickets with a valid, complete event schedule can be exported', () => {
  assert.ok(createEventCalendar({ ...record, status: 'CHECKED_IN' }))
  assert.equal(createEventCalendar({ ...record, status: 'CANCELLED' }), null)
  assert.equal(createEventCalendar({ ...record, event: null }), null)
  assert.equal(
    createEventCalendar({ ...record, event: { ...record.event, status: 'CANCELLED' } }),
    null,
  )
  assert.equal(
    createEventCalendar({ ...record, eventId: '../not-an-event' }),
    null,
  )
  assert.equal(
    createEventCalendar({
      ...record,
      event: { ...record.event, endAt: record.event.startAt },
    }),
    null,
  )
  assert.equal(
    createEventCalendar({
      ...record,
      event: { ...record.event, startAt: null },
    }),
    null,
  )
})
