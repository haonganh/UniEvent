const { Router } = require('express');
const mongoose = require('mongoose');
const Event = require('../models/Event');
const User = require('../models/User');
const Registration = require('../models/Registration');
const Question = require('../models/Question');
const QuestionVote = require('../models/QuestionVote');
const requireAuth = require('../middleware/requireAuth');
const requireRole = require('../middleware/requireRole');

const router = Router();
const voteRoutes = Router();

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
    voteCount: question.voteCount ?? 0,
    hasVoted: Boolean(question.hasVoted),
  };
}

router.get('/:eventId/questions', async (req, res) => {
  try {
    const before = req.query.before;
    const sort = req.query.sort ?? 'newest';
    if (!['newest', 'votes'].includes(sort)) {
      return res.status(400).json({ message: 'Choose newest or votes as the sort order.' });
    }
    const cursorPattern = sort === 'votes' ? /^(\d{1,10}):([a-f\d]{24})$/i : /^([a-f\d]{24})$/i;
    const cursor = typeof before === 'string' ? cursorPattern.exec(before) : null;
    if (before !== undefined && !cursor) {
      return res.status(400).json({ message: 'Invalid questions cursor.' });
    }
    const records = await Question.aggregate([
      { $match: {
        eventId: req.questionAccess.event._id,
        ...(cursor && sort === 'newest' ? { _id: { $lt: new mongoose.Types.ObjectId(cursor[1]) } } : {}),
      } },
      { $lookup: {
        from: QuestionVote.collection.name,
        let: { questionId: '$_id' },
        pipeline: [
          { $match: { $expr: { $eq: ['$questionId', '$$questionId'] } } },
          { $group: {
            _id: null,
            voteCount: { $sum: 1 },
            hasVoted: { $max: { $cond: [{ $eq: ['$userId', new mongoose.Types.ObjectId(req.auth.userId)] }, 1, 0] } },
          } },
        ],
        as: 'votes',
      } },
      { $set: {
        voteCount: { $ifNull: [{ $arrayElemAt: ['$votes.voteCount', 0] }, 0] },
        hasVoted: { $ifNull: [{ $arrayElemAt: ['$votes.hasVoted', 0] }, 0] },
      } },
      ...(cursor && sort === 'votes' ? [{ $match: { $or: [
        { voteCount: { $lt: Number(cursor[1]) } },
        { voteCount: Number(cursor[1]), _id: { $lt: new mongoose.Types.ObjectId(cursor[2]) } },
      ] } }] : []),
      { $sort: sort === 'votes' ? { voteCount: -1, _id: -1 } : { _id: -1 } },
      { $limit: 51 },
      { $unset: 'votes' },
    ]);
    await Question.populate(records, { path: 'userId', select: 'name -_id' });
    const questions = records.slice(0, 50);
    const last = questions.at(-1);
    return res.json({
      event: { _id: req.questionAccess.event._id, title: req.questionAccess.event.title },
      canAsk: req.questionAccess.canAsk,
      questions: questions.map(publicQuestion),
      nextCursor: records.length > 50 ? (sort === 'votes' ? last.voteCount + ':' + last._id : last._id.toString()) : null,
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

voteRoutes.patch('/:questionId/status', requireAuth, requireRole('ORGANIZER'), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { questionId } = req.params;
  if (!/^[a-f\d]{24}$/i.test(questionId)) {
    return res.status(404).json({ message: 'Question not found.' });
  }
  const { status } = req.body ?? {};
  if (!['ANSWERED', 'UNANSWERED'].includes(status)) {
    return res.status(400).json({ message: 'Choose ANSWERED or UNANSWERED as the question status.' });
  }
  try {
    const question = await Question.findById(questionId).select('eventId').lean();
    if (!question || !await Event.exists({ _id: question.eventId, organizerId: req.auth.userId })) {
      return res.status(404).json({ message: 'Question not found.' });
    }
    const updated = await Question.findOneAndUpdate(
      { _id: questionId, eventId: question.eventId },
      { $set: { status } },
      { returnDocument: 'after', runValidators: true }
    ).select('status').lean();
    if (!updated) return res.status(404).json({ message: 'Question not found.' });
    return res.json({ _id: updated._id, status: updated.status });
  } catch (error) {
    console.error('Unable to update question status:', error.name);
    return res.status(500).json({ message: 'Unable to update question status. Try again.' });
  }
});

voteRoutes.post('/:questionId/votes', requireAuth, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { questionId } = req.params;
  if (!/^[a-f\d]{24}$/i.test(questionId)) {
    return res.status(404).json({ message: 'Question not found.' });
  }
  try {
    const user = await User.findById(req.auth.userId).select('role').lean();
    if (!user) return res.status(401).json({ message: 'Your account is no longer available.' });
    if (user.role !== 'ATTENDEE') {
      return res.status(403).json({ message: 'Only registered attendees can vote on questions.' });
    }
    const question = await Question.findById(questionId).select('eventId').lean();
    if (!question || !await Event.exists({ _id: question.eventId })) {
      return res.status(404).json({ message: 'Question not found.' });
    }
    if (!await Registration.exists({
      eventId: question.eventId, userId: user._id, status: { $in: ['CONFIRMED', 'CHECKED_IN'] },
    })) {
      return res.status(403).json({ message: 'Register for this event before voting on questions.' });
    }
    await QuestionVote.create({ questionId, userId: user._id });
    return res.status(201).json({
      questionId,
      voteCount: await QuestionVote.countDocuments({ questionId }),
      hasVoted: true,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'You have already voted for this question.' });
    }
    console.error('Unable to vote on question:', error.name);
    return res.status(500).json({ message: 'Unable to record your vote. Try again.' });
  }
});

module.exports = { questionRoutes: router, voteRoutes };
