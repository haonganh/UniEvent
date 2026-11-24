const { Router } = require('express');
const { Types } = require('mongoose');
const Event = require('../models/Event');
const Registration = require('../models/Registration');
const requireAuth = require('../middleware/requireAuth');
const requireRole = require('../middleware/requireRole');

const router = Router();

function readEventId(req, res, next) {
  res.set('Cache-Control', 'no-store');
  if (!/^[a-f\d]{24}$/i.test(req.params.eventId)) {
    return res.status(404).json({ message: 'Event not found.' });
  }
  return next();
}

router.post('/:eventId/feedback', requireAuth, requireRole('ATTENDEE'), readEventId, async (req, res) => {
  const { eventId } = req.params;
  const { rating, comment = '' } = req.body ?? {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 ||
      typeof comment !== 'string' || comment.trim().length > 500) {
    return res.status(400).json({ message: 'Choose a rating from 1 to 5 and keep your comment within 500 characters.' });
  }

  try {
    const event = await Event.findById(eventId).select('endAt status').lean();
    if (!event) return res.status(404).json({ message: 'Event not found.' });
    if (event.status === 'CANCELLED') {
      return res.status(409).json({ message: 'Feedback is closed for this cancelled event.' });
    }
    const ticket = { eventId, userId: req.auth.userId, status: 'CHECKED_IN' };
    if (!await Registration.exists(ticket)) {
      return res.status(403).json({ message: 'Only checked-in attendees can leave feedback.' });
    }
    const submittedAt = new Date();
    if (event.endAt > submittedAt) {
      return res.status(409).json({ message: 'Feedback opens after the event ends.' });
    }
    const feedback = { rating, comment: comment.trim(), submittedAt };
    const result = await Registration.updateOne(
      { ...ticket, feedback: { $exists: false } },
      { $set: { feedback } },
      { runValidators: true }
    );
    if (!result.modifiedCount) {
      return res.status(409).json({ code: 'FEEDBACK_ALREADY_SUBMITTED', message: 'You have already submitted feedback for this event.' });
    }
    return res.status(201).json(feedback);
  } catch (error) {
    console.error('Unable to save event feedback:', error.name);
    return res.status(500).json({ message: 'Unable to save feedback. Try again.' });
  }
});

router.get('/:eventId/feedback', requireAuth, requireRole('ORGANIZER'), readEventId, async (req, res) => {
  const { eventId } = req.params;
  try {
    if (!await Event.exists({ _id: eventId, organizerId: req.auth.userId })) {
      return res.status(404).json({ message: 'Event not found.' });
    }
    const [results] = await Registration.aggregate([
      { $match: { eventId: new Types.ObjectId(eventId), 'feedback.rating': { $exists: true } } },
      { $facet: {
        summary: [{ $group: { _id: null, count: { $sum: 1 }, average: { $avg: '$feedback.rating' } } }],
        comments: [
          { $match: { 'feedback.comment': { $ne: '' } } },
          { $sort: { 'feedback.submittedAt': -1, _id: -1 } },
          { $limit: 20 },
          { $project: { _id: 0, rating: '$feedback.rating', comment: '$feedback.comment', submittedAt: '$feedback.submittedAt' } },
        ],
      } },
    ]);
    const summary = results.summary[0];
    return res.json({
      count: summary?.count ?? 0,
      average: summary?.average ?? null,
      comments: results.comments,
    });
  } catch (error) {
    console.error('Unable to load event feedback:', error.name);
    return res.status(500).json({ message: 'Unable to load feedback. Try again.' });
  }
});

module.exports = router;
