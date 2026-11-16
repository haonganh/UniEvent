const { Router } = require('express');
const mongoose = require('mongoose');
const Event = require('../models/Event');
const Registration = require('../models/Registration');
const requireAuth = require('../middleware/requireAuth');
const requireRole = require('../middleware/requireRole');
const { issueTicket, ticketCodeFor, hashTicketCode } = require('../lib/ticketCode');

const router = Router();
const myRegistrationsRouter = Router();
const attendeeOnly = [requireAuth, requireRole('ATTENDEE')];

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

myRegistrationsRouter.get('/registrations', attendeeOnly, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const records = await Registration.find({ userId: req.auth.userId })
      .select('+ticketNonce +ticketCodeHash')
      .populate({ path: 'eventId', select: 'title startAt endAt mode location status' })
      .sort({ registeredAt: -1, _id: -1 })
      .lean();
    return res.json(records.map((record) => {
      const event = record.eventId;
      return {
        ...registrationResponse(record),
        eventId: event?._id ?? null,
        event: event ? {
          title: event.title,
          startAt: event.startAt,
          endAt: event.endAt,
          mode: event.mode,
          location: record.status === 'CANCELLED' ? null : event.location,
          isPublic: event.status === 'PUBLISHED',
        } : null,
      };
    }));
  } catch (error) {
    console.error('Unable to load tickets:', error.name);
    return res.status(500).json({ message: 'Unable to load your tickets.' });
  }
});

module.exports = { registrationRoutes: router, myRegistrationsRouter };
