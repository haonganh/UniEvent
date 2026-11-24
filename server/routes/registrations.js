const { Router } = require('express');
const mongoose = require('mongoose');
const Event = require('../models/Event');
const Registration = require('../models/Registration');
const User = require('../models/User');
const { registrationCsv } = require('../lib/registrationCsv');
const requireAuth = require('../middleware/requireAuth');
const requireRole = require('../middleware/requireRole');
const { issueTicket, ticketCodeFor, hashTicketCode } = require('../lib/ticketCode');

const router = Router();
const myRegistrationsRouter = Router();
const attendeeOnly = [requireAuth, requireRole('ATTENDEE')];
const organizerOnly = [requireAuth, requireRole('ORGANIZER')];

class RegistrationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function registrationResponse(registration) {
  const { _id, eventId, status, registeredAt, cancelledAt } = registration;
  const candidate = status === 'CONFIRMED' && registration.ticketNonce
    ? ticketCodeFor(registration.ticketNonce)
    : null;
  const ticketCode = candidate && hashTicketCode(candidate) === registration.ticketCodeHash ? candidate : null;
  return { _id, eventId, status, registeredAt, cancelledAt, ticketCode };
}

async function register(eventId, userId, session) {
  const event = await Event.findOne({ _id: eventId, status: 'PUBLISHED' }).session(session).lean();
  if (!event) throw new RegistrationError(404, 'Event not found.');

  const previous = await Registration.findOne({ eventId, userId }).session(session);
  if (previous && previous.status !== 'CANCELLED') {
    throw new RegistrationError(409, 'You are already registered for this event.');
  }

  const now = new Date();
  if (event.registrationDeadline <= now || event.startAt <= now) {
    throw new RegistrationError(409, 'Registration is closed.');
  }
  if (event.reservedCount >= event.capacity) {
    throw new RegistrationError(409, 'This event is full.');
  }

  const seat = await Event.updateOne({
    _id: eventId,
    status: 'PUBLISHED',
    startAt: { $gt: now },
    registrationDeadline: { $gt: now },
    $expr: { $lt: ['$reservedCount', '$capacity'] },
  }, { $inc: { reservedCount: 1 } }, { session });
  if (!seat.modifiedCount) throw new RegistrationError(409, 'Registration is closed or the event is full.');

  const registration = previous ?? new Registration({ eventId, userId });
  registration.status = 'CONFIRMED';
  registration.registeredAt = now;
  registration.cancelledAt = null;
  registration.set(issueTicket());
  return registration.save({ session });
}

async function cancel(eventId, userId, session) {
  const registration = await Registration.findOne({ eventId, userId })
    .select('+ticketNonce +ticketCodeHash')
    .session(session);
  if (!registration || registration.status === 'CANCELLED') {
    throw new RegistrationError(404, 'Active registration not found.');
  }
  if (registration.status !== 'CONFIRMED') {
    throw new RegistrationError(409, 'This registration cannot be cancelled.');
  }

  // Existing attendees can cancel even if an Organizer has hidden the event.
  const event = await Event.findById(eventId).session(session).lean();
  if (!event) throw new RegistrationError(404, 'Event not found.');

  const now = new Date();
  if (event.startAt <= now) throw new RegistrationError(409, 'The event has already started.');
  const seat = await Event.updateOne({
    _id: eventId,
    startAt: { $gt: now },
    reservedCount: { $gt: 0 },
  }, { $inc: { reservedCount: -1 } }, { session });
  if (!seat.modifiedCount) throw new RegistrationError(409, 'The reservation could not be released.');

  registration.status = 'CANCELLED';
  registration.cancelledAt = now;
  registration.ticketNonce = undefined;
  registration.ticketCodeHash = undefined;
  return registration.save({ session });
}

function handleRegistration(operation, successStatus) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { eventId } = req.params;
    if (!/^[a-f\d]{24}$/i.test(eventId)) {
      return res.status(404).json({ message: 'Event not found.' });
    }

    try {
      const registration = await mongoose.connection.transaction(
        (session) => operation(eventId, req.auth.userId, session)
      );
      if (operation === cancel) {
        req.app.get('questionRealtime')?.revokeAttendee(eventId, req.auth.userId);
      }
      return res.status(successStatus).json(registrationResponse(registration));
    } catch (error) {
      if (error instanceof RegistrationError) {
        return res.status(error.status).json({ message: error.message });
      }
      if (operation === register && error.code === 11000 && error.keyPattern?.eventId && error.keyPattern?.userId) {
        return res.status(409).json({ message: 'You are already registered for this event.' });
      }
      console.error('Unable to process registration:', error.name);
      return res.status(500).json({ message: 'Unable to process your registration.' });
    }
  };
}

router.post('/:eventId/registrations', attendeeOnly, handleRegistration(register, 201));
router.delete('/:eventId/registration', attendeeOnly, handleRegistration(cancel, 200));

async function sendRoster(req, res, asCsv = false) {
  res.set('Cache-Control', 'no-store');
  const { eventId } = req.params;
  if (!/^[a-f\d]{24}$/i.test(eventId)) {
    return res.status(404).json({ message: 'Event not found.' });
  }

  const { q = '', status, page: rawPage = '1' } = req.query;
  const page = Number(rawPage);
  const pageSize = 25;
  if (typeof q !== 'string' || q.length > 100 ||
      (status !== undefined && !['CONFIRMED', 'CHECKED_IN', 'CANCELLED'].includes(status)) ||
      (!asCsv && (typeof rawPage !== 'string' || !/^[1-9]\d*$/.test(rawPage) ||
      !Number.isSafeInteger(page * pageSize)))) {
    return res.status(400).json({ message: 'Invalid registration search, status, or page.' });
  }

  try {
    const event = await Event.exists({ _id: eventId, organizerId: req.auth.userId });
    if (!event) return res.status(404).json({ message: 'Event not found.' });

    const search = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const records = await Registration.aggregate([
      { $match: { eventId: event._id, ...(status ? { status } : {}) } },
      { $lookup: {
        from: User.collection.name,
        localField: 'userId',
        foreignField: '_id',
        pipeline: [{ $project: { _id: 0, name: 1, email: 1 } }],
        as: 'attendee',
      } },
      { $unwind: { path: '$attendee', preserveNullAndEmptyArrays: true } },
      ...(search ? [{ $match: { $or: [
        { 'attendee.name': { $regex: search, $options: 'i' } },
        { 'attendee.email': { $regex: search, $options: 'i' } },
      ] } }] : []),
      { $sort: { registeredAt: -1, _id: -1 } },
      ...(asCsv ? [] : [{ $skip: (page - 1) * pageSize }, { $limit: pageSize + 1 }]),
      { $project: {
        name: { $ifNull: ['$attendee.name', 'Unavailable attendee'] },
        email: { $ifNull: ['$attendee.email', null] },
        status: 1,
        registeredAt: 1,
        checkedInAt: { $ifNull: ['$checkedInAt', null] },
      } },
    ]);
    if (asCsv) {
      const csv = registrationCsv(records);
      return res.attachment('registrations-' + event._id + '.csv').type('text/csv').send(csv);
    }
    return res.json({
      registrations: records.slice(0, pageSize),
      page,
      hasNextPage: records.length > pageSize,
    });
  } catch (error) {
    console.error('Unable to load event registrations:', error.name);
    return res.status(500).json({ message: 'Unable to load event registrations. Try again.' });
  }
}

router.get('/:eventId/registrations', organizerOnly, (req, res) => sendRoster(req, res));
router.get('/:eventId/registrations.csv', organizerOnly, (req, res) => sendRoster(req, res, true));

router.get('/:eventId/stats', organizerOnly, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { eventId } = req.params;
  if (!/^[a-f\d]{24}$/i.test(eventId)) {
    return res.status(404).json({ message: 'Event not found.' });
  }

  try {
    const event = await Event.exists({ _id: eventId, organizerId: req.auth.userId });
    if (!event) return res.status(404).json({ message: 'Event not found.' });

    const [counts] = await Registration.aggregate([
      { $match: { eventId: event._id, status: { $in: ['CONFIRMED', 'CHECKED_IN'] } } },
      { $group: {
        _id: null,
        activeRegistrations: { $sum: 1 },
        checkedIn: { $sum: { $cond: [{ $eq: ['$status', 'CHECKED_IN'] }, 1, 0] } },
      } },
    ]);
    const { activeRegistrations, checkedIn } = counts ?? { activeRegistrations: 0, checkedIn: 0 };
    return res.json({
      activeRegistrations,
      checkedIn,
      attendanceRate: activeRegistrations ? Math.round(100 * checkedIn / activeRegistrations) : 0,
    });
  } catch (error) {
    console.error('Unable to load attendance statistics:', error.name);
    return res.status(500).json({ message: 'Unable to load attendance statistics. Try again.' });
  }
});

router.post('/:eventId/checkins', organizerOnly, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { eventId } = req.params;
  if (!/^[a-f\d]{24}$/i.test(eventId)) {
    return res.status(404).json({ message: 'Event not found.' });
  }
  const { ticketCode } = req.body ?? {};
  if (typeof ticketCode !== 'string' || ticketCode.length > 64 ||
      !/^[a-f\d]{16}$/i.test(ticketCode.replace(/[-\s]/g, ''))) {
    return res.status(400).json({ message: 'Enter a valid ticket code.' });
  }

  try {
    const event = await Event.findOne({ _id: eventId, organizerId: req.auth.userId }).select('status').lean();
    if (!event) return res.status(404).json({ message: 'Event not found.' });
    if (event.status === 'CANCELLED') {
      return res.status(409).json({ message: 'Check-in is closed for this cancelled event.' });
    }
    const ticket = { eventId, ticketCodeHash: hashTicketCode(ticketCode) };
    const notFound = () => res.status(404).json({ message: 'No active ticket with this code was found for this event.' });
    const alreadyCheckedIn = () => res.status(409).json({ message: 'This ticket has already been checked in.' });
    const registration = await Registration.findOne(ticket)
      .select('status userId')
      .populate({ path: 'userId', select: 'name -_id' })
      .lean();
    if (!registration) return notFound();
    if (registration.status === 'CHECKED_IN') return alreadyCheckedIn();
    if (!registration.userId || registration.status !== 'CONFIRMED') return notFound();

    const checkedInAt = new Date();
    // Match the original code and status so a competing check-in or cancellation cannot be overwritten.
    const update = await Registration.updateOne(
      { ...ticket, _id: registration._id, status: 'CONFIRMED' },
      { $set: { status: 'CHECKED_IN', checkedInAt }, $unset: { ticketNonce: 1 } },
      { runValidators: true }
    );
    if (!update.modifiedCount) {
      return await Registration.exists({ ...ticket, status: 'CHECKED_IN' }) ? alreadyCheckedIn() : notFound();
    }

    return res.json({
      _id: registration._id,
      eventId,
      status: 'CHECKED_IN',
      checkedInAt,
      attendeeName: registration.userId.name,
    });
  } catch (error) {
    console.error('Unable to check in attendee:', error.name);
    return res.status(500).json({ message: 'Unable to check in this attendee. Try again.' });
  }
});

myRegistrationsRouter.get('/registrations', attendeeOnly, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const records = await Registration.find({ userId: req.auth.userId })
      .select('+ticketNonce +ticketCodeHash +feedback')
      .populate({ path: 'eventId', select: 'title startAt endAt mode location status cancellationReason cancelledAt' })
      .sort({ registeredAt: -1, _id: -1 })
      .lean();
    return res.json(records.map((record) => {
      const event = record.eventId;
      const eventCancelled = event?.status === 'CANCELLED';
      const ticket = eventCancelled
        ? { ...record, status: 'CANCELLED', cancelledAt: record.cancelledAt ?? event.cancelledAt }
        : record;
      return {
        ...registrationResponse(ticket),
        hasFeedback: Boolean(record.feedback),
        eventId: event?._id ?? null,
        event: event ? {
          title: event.title,
          startAt: event.startAt,
          endAt: event.endAt,
          mode: event.mode,
          location: ticket.status === 'CANCELLED' ? null : event.location,
          isPublic: event.status === 'PUBLISHED',
          status: event.status,
          ...(eventCancelled ? { cancellationReason: event.cancellationReason } : {}),
        } : null,
      };
    }));
  } catch (error) {
    console.error('Unable to load tickets:', error.name);
    return res.status(500).json({ message: 'Unable to load your tickets.' });
  }
});

module.exports = { registrationRoutes: router, myRegistrationsRouter };
