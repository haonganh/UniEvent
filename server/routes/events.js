const { Router } = require('express');
const Event = require('../models/Event');
const requireAuth = require('../middleware/requireAuth');
const requireRole = require('../middleware/requireRole');

const router = Router();
const textFields = ['title', 'description', 'location'];
const dateFields = ['startAt', 'endAt', 'registrationDeadline'];
const editableFields = [...textFields, ...dateFields, 'mode', 'capacity', 'status'];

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

router.get('/:eventId', async (req, res) => {
  const { eventId } = req.params;
  if (!/^[a-f\d]{24}$/i.test(eventId)) {
    return res.status(404).json({ message: 'Event not found.' });
  }

  try {
    const event = await Event.findOne({ _id: eventId, status: 'PUBLISHED' })
      .select('_id title description startAt endAt mode location capacity reservedCount registrationDeadline organizerId')
      .populate({ path: 'organizerId', select: 'name -_id' })
      .lean();
    if (!event) return res.status(404).json({ message: 'Event not found.' });

    const { organizerId, ...details } = event;
    return res.json({ ...details, organizerName: organizerId?.name ?? null });
  } catch (error) {
    console.error('Unable to load event details:', error.name);
    return res.status(500).json({ message: 'Unable to load the event.' });
  }
});

function readEventFields(input, partial = false) {
  const fields = {};
  const shouldRead = (key) => !partial || Object.hasOwn(input, key);

  for (const key of textFields) {
    if (!shouldRead(key)) continue;
    if (typeof input[key] !== 'string' || !input[key].trim()) {
      return { error: 'Title, description, and location must be non-empty text.' };
    }
    fields[key] = input[key].trim();
  }
  if (shouldRead('mode')) {
    if (!['ONLINE', 'OFFLINE'].includes(input.mode)) return { error: 'Mode must be ONLINE or OFFLINE.' };
    fields.mode = input.mode;
  }
  if (shouldRead('capacity')) {
    if (!Number.isSafeInteger(input.capacity) || input.capacity < 1) {
      return { error: 'Capacity must be a positive whole number.' };
    }
    fields.capacity = input.capacity;
  }
  for (const key of dateFields) {
    if (!shouldRead(key)) continue;
    const timestamp = parseTimestamp(input[key]);
    if (!timestamp) return { error: 'Provide valid ISO 8601 dates with a time zone.' };
    fields[key] = timestamp;
  }
  if (partial && shouldRead('status')) {
    if (!['PUBLISHED', 'HIDDEN'].includes(input.status)) return { error: 'Status must be PUBLISHED or HIDDEN.' };
    fields.status = input.status;
  }
  return { fields };
}

function scheduleError({ startAt, endAt, registrationDeadline }) {
  if (endAt <= startAt) return 'The end time must be after the start time.';
  if (registrationDeadline > startAt) return 'The registration deadline cannot be after the start time.';
  return null;
}

router.post('/', requireAuth, requireRole('ORGANIZER'), async (req, res) => {
  const { fields, error } = readEventFields(req.body ?? {});
  const message = error || scheduleError(fields);
  if (message) {
    return res.status(400).json({ message });
  }

  try {
    const event = await Event.create({
      ...fields,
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

router.patch('/:eventId', requireAuth, requireRole('ORGANIZER'), async (req, res) => {
  const { eventId } = req.params;
  if (!/^[a-f\d]{24}$/i.test(eventId)) {
    return res.status(400).json({ message: 'Invalid event ID.' });
  }

  const input = req.body;
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      !Object.keys(input).length || Object.keys(input).some((key) => !editableFields.includes(key))) {
    return res.status(400).json({ message: 'Provide one or more editable event fields.' });
  }
  const { fields, error } = readEventFields(input, true);
  if (error) return res.status(400).json({ message: error });

  const ownerFilter = { _id: eventId, organizerId: req.auth.userId };
  try {
    const existing = await Event.findOne(ownerFilter).lean();
    if (!existing) return res.status(404).json({ message: 'Event not found.' });

    const updateFilter = { ...ownerFilter };
    if (dateFields.some((key) => Object.hasOwn(fields, key))) {
      const message = scheduleError({ ...existing, ...fields });
      if (message) return res.status(400).json({ message });

      // Verify the schedule used for validation still matches at write time.
      for (const key of dateFields) updateFilter[key] = existing[key];
    }
    if (Object.hasOwn(fields, 'capacity')) {
      if (fields.capacity < existing.reservedCount) {
        return res.status(409).json({ message: 'Capacity cannot be lower than the number of reservations.' });
      }
      updateFilter.reservedCount = { $lte: fields.capacity };
    }

    const updated = await Event.findOneAndUpdate(updateFilter, { $set: fields }, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!updated) {
      return res.status(409).json({ message: 'The event changed. Reload it and try again.' });
    }
    return res.json(updated);
  } catch (error) {
    console.error('Unable to update event:', error.name);
    return res.status(500).json({ message: 'Unable to update the event.' });
  }
});

module.exports = router;
