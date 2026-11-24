const { Router } = require('express');
const mongoose = require('mongoose');
const Event = require('../models/Event');
const Registration = require('../models/Registration');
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

router.get('/', async (req, res) => {
  const filter = { status: 'PUBLISHED' };
  try {
    // Keep the original array response for clients that do not request browsing.
    if (Object.keys(req.query).length === 0) {
      return res.json(await Event.find(filter).sort({ startAt: 1 }).lean());
    }

    const { q = '', mode, from, until, available, page: rawPage = '1' } = req.query;
    const pageSize = 9;
    const page = typeof rawPage === 'string' ? Number(rawPage) : NaN;
    const start = from === undefined ? null : parseTimestamp(from);
    const end = until === undefined ? null : parseTimestamp(until);
    if (typeof q !== 'string' || q.length > 100 ||
        (mode !== undefined && !['ONLINE', 'OFFLINE'].includes(mode)) ||
        (available !== undefined && !['true', 'false'].includes(available)) ||
        (from !== undefined && !start) || (until !== undefined && !end) ||
        (start && end && start >= end) ||
        !Number.isSafeInteger(page * pageSize) || !/^[1-9]\d*$/.test(rawPage)) {
      return res.status(400).json({ message: 'Invalid event search, filters, or page.' });
    }

    const search = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (search) filter.title = { $regex: search, $options: 'i' };
    if (mode) filter.mode = mode;
    if (start || end || available === 'true') {
      filter.startAt = {
        ...(start ? { $gte: start } : {}),
        ...(end ? { $lt: end } : {}),
      };
    }
    if (available === 'true') {
      const now = new Date();
      filter.startAt.$gt = now;
      filter.registrationDeadline = { $gt: now };
      filter.$expr = { $gt: ['$capacity', { $ifNull: ['$reservedCount', 0] }] };
    }

    const rows = await Event.find(filter)
      .select('title description startAt mode location capacity reservedCount')
      .sort({ startAt: 1, _id: 1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize + 1)
      .lean();
    return res.json({ events: rows.slice(0, pageSize), page, hasNextPage: rows.length > pageSize });
  } catch (error) {
    console.error('Could not load events:', error.name);
    return res.status(500).json({ message: 'Unable to load events.' });
  }
});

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

    if (existing.status === 'CANCELLED') {
      return res.status(409).json({ message: 'Cancelled events cannot be edited or republished.' });
    }
    const updateFilter = { ...ownerFilter, status: existing.status };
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

router.post('/:eventId/cancellation', requireAuth, requireRole('ORGANIZER'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { eventId } = req.params;
  if (!/^[a-f\d]{24}$/i.test(eventId)) {
    return res.status(404).json({ message: 'Event not found.' });
  }

  const { reason = '' } = req.body ?? {};
  if (typeof reason !== 'string' || reason.trim().length > 300) {
    return res.status(400).json({ message: 'Keep the cancellation reason within 300 characters.' });
  }

  const ownerFilter = { _id: eventId, organizerId: req.auth.userId };
  try {
    const result = await mongoose.connection.transaction(async (session) => {
      const cancelledAt = new Date();
      const event = await Event.findOneAndUpdate(
        { ...ownerFilter, status: { $in: ['PUBLISHED', 'HIDDEN'] }, startAt: { $gt: cancelledAt } },
        { $set: { status: 'CANCELLED', cancelledAt, cancellationReason: reason.trim(), reservedCount: 0 } },
        { session, returnDocument: 'after', runValidators: true }
      ).lean();

      if (!event) {
        const current = await Event.findOne(ownerFilter).session(session).lean();
        if (!current) return { status: 404, message: 'Event not found.' };
        if (current.status === 'CANCELLED') return { event: current };
        return { status: 409, message: 'Only events that have not started can be cancelled.' };
      }

      await Registration.updateMany(
        { eventId, status: { $in: ['CONFIRMED', 'CHECKED_IN'] } },
        { $set: { status: 'CANCELLED', cancelledAt }, $unset: { ticketNonce: 1, ticketCodeHash: 1 } },
        { session, runValidators: true }
      );

      return { event };
    });

    if (!result.event) return res.status(result.status).json({ message: result.message });
    req.app.get('questionRealtime')?.revokeEvent(eventId);
    return res.json(result.event);
  } catch (error) {
    console.error('Unable to cancel event:', error.name);
    return res.status(500).json({ message: 'Unable to cancel the event. Try again.' });
  }
});

module.exports = router;
