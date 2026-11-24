const mongoose = require('mongoose');

const eventSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    mode: { type: String, enum: ['ONLINE', 'OFFLINE'], required: true },
    location: { type: String, required: true, trim: true },
    capacity: { type: Number, required: true, min: 1 },
    reservedCount: { type: Number, default: 0, min: 0 },
    registrationDeadline: { type: Date, required: true },
    organizerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    status: { type: String, enum: ['PUBLISHED', 'HIDDEN'], default: 'PUBLISHED' },
    seedKey: { type: String, unique: true, sparse: true },
  },
  { timestamps: true }
);

eventSchema.index({ status: 1, startAt: 1, _id: 1 });

module.exports = mongoose.model('Event', eventSchema);
