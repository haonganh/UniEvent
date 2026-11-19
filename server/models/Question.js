const mongoose = require('mongoose');

const questionSchema = new mongoose.Schema({
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  content: { type: String, required: true, trim: true, maxlength: 1000 },
  status: { type: String, enum: ['UNANSWERED', 'ANSWERED'], default: 'UNANSWERED' },
}, { timestamps: true });

questionSchema.index({ eventId: 1, _id: -1 });

module.exports = mongoose.model('Question', questionSchema);
