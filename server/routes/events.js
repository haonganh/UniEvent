const { Router } = require('express');
const Event = require('../models/Event');
const requireAuth = require('../middleware/requireAuth');
const requireRole = require('../middleware/requireRole');

const router = Router();

function parseTimestamp(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return null;
  }

  const day = value.slice(0, 10);
  const calendarDay = new Date(day + 'T00:00:00Z');
  const timestamp = new Date(value);
  if (!Number.isFinite(calendarDay.getTime()) || calendarDay.toISOString().slice(0, 10) !== day ||
      !Number.isFinite(timestamp.getTime()) || value.slice(11, 13) === '24') {
    return null;
  }
  return timestamp;
}

router.post('/', requireAuth, requireRole('ORGANIZER'), async (req, res) => {
  const { title, description, startAt, endAt, mode, location, capacity, registrationDeadline } = req.body ?? {};

  if ([title, description, location].some((field) => typeof field !== 'string' || !field.trim())) {
    return res.status(400).json({ message: 'Title, description, and location are required.' });
  }
  if (!['ONLINE', 'OFFLINE'].includes(mode)) {
    return res.status(400).json({ message: 'Mode must be ONLINE or OFFLINE.' });
  }
  if (!Number.isSafeInteger(capacity) || capacity < 1) {
    return res.status(400).json({ message: 'Capacity must be a positive whole number.' });
  }

  const start = parseTimestamp(startAt);
  const end = parseTimestamp(endAt);
  const deadline = parseTimestamp(registrationDeadline);
  if (!start || !end || !deadline) {
    return res.status(400).json({ message: 'Provide valid ISO 8601 dates with a time zone.' });
  }
  if (end <= start) {
    return res.status(400).json({ message: 'The end time must be after the start time.' });
  }
  if (deadline > start) {
    return res.status(400).json({ message: 'The registration deadline cannot be after the start time.' });
  }

  try {
    const event = await Event.create({
      title: title.trim(),
      description: description.trim(),
      startAt: start,
      endAt: end,
      mode,
      location: location.trim(),
      capacity,
      registrationDeadline: deadline,
      organizerId: req.auth.userId,
      status: 'PUBLISHED',
      reservedCount: 0,
    });
    return res.status(201).json(event);
  } catch (error) {
    console.error('Unable to create event:', error.name);
    return res.status(500).json({ message: 'Unable to create the event.' });
  }
});

module.exports = router;
