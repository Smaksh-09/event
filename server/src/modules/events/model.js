const { Schema } = require('mongoose');
const { maxSeats, categories } = require('./schema');

const schema = new Schema(
  {
    eventCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      unique: true,
    },
    name: { type: String, required: true },
    venue: { type: String, required: true },
    category: { type: String, enum: categories, required: true },
    startsAt: { type: Date, required: true },
    ticketPriceMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    totalSeats: {
      type: Number,
      required: true,
      min: 1,
      max: maxSeats,
      validate: Number.isInteger,
    },
    availableSeats: {
      type: Number,
      required: true,
      min: 0,
      max: maxSeats,
      validate: Number.isInteger,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deletedAt: { type: Date, default: null },
    description: String,
    imageUrl: String,
  },
  { timestamps: true },
);
schema.index({ deletedAt: 1, startsAt: 1, _id: 1 });
module.exports = schema;
