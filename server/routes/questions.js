const { Router } = require('express');
const Event = require('../models/Event');
const User = require('../models/User');
const Registration = require('../models/Registration');
const Question = require('../models/Question');
const requireAuth = require('../middleware/requireAuth');

const router = Router();

router.use('/:eventId/questions', requireAuth, async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const { eventId } = req.params;
  if (!/^[a-f\d]{24}$/i.test(eventId)) {
    return res.status(404).json({ message: 'Event not found.' });
  }
  try {
    const user = await User.findById(req.auth.userId).select('role').lean();
    if (!user) return res.status(401).json({ message: 'Your account is no longer available.' });
    const event = await Event.findById(eventId).select('title organizerId').lean();
    if (!event) return res.status(404).json({ message: 'Event not found.' });
    const organizer = user.role === 'ORGANIZER' && String(event.organizerId) === user._id.toString();
    const attendee = user.role === 'ATTENDEE' && await Registration.exists({
      eventId, userId: user._id, status: { $in: ['CONFIRMED', 'CHECKED_IN'] },
    });
    if (!organizer && !attendee) {
      return res.status(403).json({ message: 'Only registered attendees and the event Organizer can access questions.' });
    }
    req.questionAccess = { event, canAsk: Boolean(attendee) };
    return next();
  } catch (error) {
    console.error('Unable to authorize event questions:', error.name);
    return res.status(500).json({ message: 'Unable to access event questions. Try again.' });
  }
});

function publicQuestion(question) {
  return {
    _id: question._id,
    content: question.content,
    authorName: question.userId?.name ?? 'Former attendee',
    status: question.status,
    createdAt: question.createdAt,
  };
}

router.get('/:eventId/questions', async (req, res) => {
  try {
    const before = req.query.before;
    if (before !== undefined && (typeof before !== 'string' || !/^[a-f\d]{24}$/i.test(before))) {
      return res.status(400).json({ message: 'Invalid questions cursor.' });
    }
    const records = await Question.find({
      eventId: req.params.eventId,
      ...(before ? { _id: { $lt: before } } : {}),
    }).sort({ _id: -1 }).limit(51)
      .populate({ path: 'userId', select: 'name -_id' }).lean();
    const questions = records.slice(0, 50);
    return res.json({
      event: { _id: req.questionAccess.event._id, title: req.questionAccess.event.title },
      canAsk: req.questionAccess.canAsk,
      questions: questions.map(publicQuestion),
      nextCursor: records.length > 50 ? questions.at(-1)._id : null,
    });
  } catch (error) {
    console.error('Unable to load event questions:', error.name);
    return res.status(500).json({ message: 'Unable to load questions. Try again.' });
  }
});

router.post('/:eventId/questions', async (req, res) => {
  if (!req.questionAccess.canAsk) {
    return res.status(403).json({ message: 'Only registered attendees can ask questions.' });
  }
  const { content } = req.body ?? {};
  if (typeof content !== 'string' || !content.trim() || content.trim().length > 1000) {
    return res.status(400).json({ message: 'Enter a question between 1 and 1,000 characters.' });
  }
  try {
    const question = await Question.create({
      eventId: req.params.eventId, userId: req.auth.userId, content: content.trim(),
    });
    await question.populate({ path: 'userId', select: 'name -_id' });
    return res.status(201).json(publicQuestion(question));
  } catch (error) {
    console.error('Unable to submit question:', error.name);
    return res.status(500).json({ message: 'Unable to submit your question. Try again.' });
  }
});

module.exports = router;
