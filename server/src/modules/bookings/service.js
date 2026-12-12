const { ApiError, list } = require('../../lib/http');
const { active, notFound } = require('../events/service');

const started = () =>
  new ApiError(409, 'EVENT_STARTED', 'Event has already started');
const cancelled = () =>
  new ApiError(409, 'BOOKING_CANCELLED', 'Booking is already cancelled');
const unavailable = () =>
  new ApiError(409, 'EVENT_UNAVAILABLE', 'Event is unavailable');

function bookingDto(booking) {
  const {
    eventName,
    eventCode,
    tickets,
    unitPriceMinor,
    totalPriceMinor,
    currency,
    bookedAt,
    status,
    cancelledAt,
  } = booking;
  return {
    id: String(booking._id),
    eventId: String(booking.eventId),
    eventName,
    eventCode,
    tickets,
    unitPriceMinor,
    totalPriceMinor,
    currency,
    bookedAt,
    status,
    cancelledAt,
  };
}

async function book({ Event, Booking }, eventId, userId, tickets, clock) {
  const booking = await Event.db.transaction(async (session) => {
    const now = clock();
    const event = await Event.findOneAndUpdate(
      {
        _id: eventId,
        ...active,
        startsAt: { $gt: now },
        availableSeats: { $gte: tickets },
      },
      { $inc: { availableSeats: -tickets } },
      { new: true, session },
    );
    if (!event) {
      const existing = await Event.findOne({ _id: eventId, ...active })
        .session(session)
        .lean();
      if (!existing) throw notFound();
      if (existing.startsAt <= now) throw started();
      throw new ApiError(
        409,
        'INSUFFICIENT_SEATS',
        'Not enough tickets available',
      );
    }
    const totalPriceMinor = event.ticketPriceMinor * tickets;
    if (!Number.isSafeInteger(totalPriceMinor)) {
      throw new ApiError(
        409,
        'PRICE_OVERFLOW',
        'Booking total exceeds the supported amount',
      );
    }
    const [created] = await Booking.create(
      [
        {
          eventId,
          userId,
          tickets,
          totalPriceMinor,
          unitPriceMinor: event.ticketPriceMinor,
          eventName: event.name,
          eventCode: event.eventCode,
          bookedAt: now,
        },
      ],
      { session },
    );
    return created;
  });
  return bookingDto(booking);
}

function history(Booking, userId, input) {
  return list(
    Booking,
    { userId },
    input,
    { bookedAt: -1, _id: -1 },
    bookingDto,
  );
}

async function cancel({ Event, Booking }, bookingId, userId, clock) {
  const booking = await Booking.db.transaction(async (session) => {
    const now = clock();
    const record = await Booking.findById(bookingId).session(session).lean();
    if (!record)
      throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    if (String(record.userId) !== userId)
      throw new ApiError(403, 'FORBIDDEN', 'Booking belongs to another user');
    if (record.status !== 'CONFIRMED') throw cancelled();
    const event = await Event.findOne({ _id: record.eventId, ...active })
      .session(session)
      .lean();
    if (!event) throw unavailable();
    if (event.startsAt <= now) throw started();

    const updated = await Booking.updateOne(
      { _id: bookingId, userId, status: 'CONFIRMED' },
      { $set: { status: 'CANCELLED', cancelledAt: now } },
      { session },
    );
    if (updated.modifiedCount !== 1) throw cancelled();
    const restored = await Event.updateOne(
      {
        _id: record.eventId,
        ...active,
        startsAt: { $gt: now },
        $expr: {
          $lte: [
            '$availableSeats',
            { $subtract: ['$totalSeats', record.tickets] },
          ],
        },
      },
      { $inc: { availableSeats: record.tickets } },
      { session },
    );
    if (restored.modifiedCount !== 1) throw unavailable();
    return { ...record, status: 'CANCELLED', cancelledAt: now };
  });
  return bookingDto(booking);
}

module.exports = { book, history, cancel };
