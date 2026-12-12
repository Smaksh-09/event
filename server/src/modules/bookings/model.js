const { Schema } = require('mongoose');

const schema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
  eventName: { type: String, required: true },
  eventCode: { type: String, required: true },
  tickets: {
    type: Number,
    min: 1,
    required: true,
    validate: Number.isSafeInteger,
  },
  unitPriceMinor: {
    type: Number,
    min: 0,
    required: true,
    validate: Number.isSafeInteger,
  },
  totalPriceMinor: {
    type: Number,
    min: 0,
    required: true,
    validate: Number.isSafeInteger,
  },
  currency: { type: String, enum: ['INR'], default: 'INR' },
  bookedAt: { type: Date, required: true },
  status: {
    type: String,
    enum: ['CONFIRMED', 'CANCELLED'],
    default: 'CONFIRMED',
  },
  cancelledAt: { type: Date, default: null },
});
schema.index({ userId: 1, bookedAt: -1, _id: -1 });
schema.index({ eventId: 1, status: 1 });
module.exports = schema;
