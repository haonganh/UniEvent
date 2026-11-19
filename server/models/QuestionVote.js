const mongoose = require('mongoose');

const questionVoteSchema = new mongoose.Schema({
  questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

questionVoteSchema.index({ questionId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model('QuestionVote', questionVoteSchema);
