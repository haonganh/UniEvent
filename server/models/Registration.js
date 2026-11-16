const mongoose = require('mongoose');

const registrationSchema = new mongoose.Schema({
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['CONFIRMED', 'CANCELLED', 'CHECKED_IN'], required: true },
  registeredAt: { type: Date, required: true },
  cancelledAt: { type: Date, default: null },
}, { timestamps: true });

registrationSchema.index({ eventId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model('Registration', registrationSchema);
