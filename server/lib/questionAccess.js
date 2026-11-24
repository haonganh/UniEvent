const Event = require('../models/Event');
const User = require('../models/User');
const Registration = require('../models/Registration');

class QuestionAccessError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function questionAccess(eventId, userId) {
  if (typeof eventId !== 'string' || !/^[a-f\d]{24}$/i.test(eventId)) {
    throw new QuestionAccessError(404, 'Event not found.');
  }
  const user = await User.findById(userId).select('role').lean();
  if (!user) throw new QuestionAccessError(401, 'Your account is no longer available.');
  const event = await Event.findById(eventId).select('title organizerId status').lean();
  if (!event) throw new QuestionAccessError(404, 'Event not found.');
  if (event.status === 'CANCELLED') {
    throw new QuestionAccessError(409, 'Q&A is closed for this cancelled event.');
  }

  if (user.role === 'ORGANIZER' && String(event.organizerId) === user._id.toString()) {
    return { event, canAsk: false };
  }
  if (user.role === 'ATTENDEE' && await Registration.exists({
    eventId, userId: user._id, status: { $in: ['CONFIRMED', 'CHECKED_IN'] },
  })) {
    return { event, canAsk: true };
  }

  throw new QuestionAccessError(403, 'Only registered attendees and the event Organizer can access questions.');
}

module.exports = { questionAccess, QuestionAccessError };
