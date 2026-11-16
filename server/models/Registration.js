const mongoose = require('mongoose');

const registrationSchema = new mongoose.Schema({
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['CONFIRMED', 'CANCELLED', 'CHECKED_IN'], required: true },
  registeredAt: { type: Date, required: true },
  cancelledAt: { type: Date, default: null },
  checkedInAt: { type: Date, default: null },
  ticketNonce: { type: String, select: false },
  ticketCodeHash: { type: String, select: false },
}, { timestamps: true });

registrationSchema.index({ eventId: 1, userId: 1 }, { unique: true });
registrationSchema.index({ ticketCodeHash: 1 }, { unique: true, sparse: true });
registrationSchema.index({ userId: 1, registeredAt: -1, _id: -1 });

module.exports = mongoose.model('Registration', registrationSchema);
