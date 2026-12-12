const { ApiError, list } = require('../../lib/http');
const { maxSeats } = require('./schema');

const active = { deletedAt: null };
const noBookings = { $expr: { $eq: ['$availableSeats', '$totalSeats'] } };
const restricted = ['eventCode', 'venue', 'startsAt'];
const notFound = () => new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found');
const conflict = () =>
  new ApiError(
    409,
    'EVENT_MUTATION_CONFLICT',
    'Event cannot be changed with this request',
  );

function eventDto(event) {
  const {
    eventCode,
    name,
    venue,
    category,
    startsAt,
    ticketPriceMinor,
    totalSeats,
    availableSeats,
    description,
    imageUrl,
  } = event;
  return {
    id: String(event._id),
    eventCode,
    name,
    venue,
    category,
    startsAt,
    ticketPriceMinor,
    totalSeats,
    availableSeats,
    description,
    imageUrl,
  };
}

function literalRegex(value) {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}

function listEvents(Event, filters, now, admin = false) {
  const query = { ...active };
  if (!admin) {
    query.startsAt = { $gt: now };
    if (filters.from) query.startsAt.$gte = filters.from;
    if (filters.to) query.startsAt.$lte = filters.to;
    for (const field of ['name', 'venue']) {
      if (filters[field]) query[field] = literalRegex(filters[field]);
    }
    if (filters.category) query.category = filters.category;
    const { minPriceMinor, maxPriceMinor } = filters;
    if (minPriceMinor !== undefined || maxPriceMinor !== undefined) {
      query.ticketPriceMinor = {};
      if (minPriceMinor !== undefined)
        query.ticketPriceMinor.$gte = minPriceMinor;
      if (maxPriceMinor !== undefined)
        query.ticketPriceMinor.$lte = maxPriceMinor;
    }
  }
  const direction = filters.sort === '-startsAt' ? -1 : 1;
  return list(
    Event,
    query,
    filters,
    { startsAt: direction, _id: direction },
    eventDto,
  );
}

async function getEvent(Event, id) {
  const event = await Event.findOne({ _id: id, ...active }).lean();
  if (!event) throw notFound();
  return eventDto(event);
}

async function checkMutation(Event, id, event) {
  if (event) return eventDto(event);
  if (!(await Event.exists({ _id: id, ...active }))) throw notFound();
  throw conflict();
}

async function uniqueCode(operation) {
  try {
    return await operation();
  } catch (error) {
    if (error.code !== 11000) throw error;
    throw new ApiError(
      409,
      'EVENT_CODE_EXISTS',
      'Event code is already in use',
    );
  }
}

async function createEvent(Event, input, userId, now) {
  if (input.startsAt <= now)
    throw new ApiError(400, 'INVALID_START', 'Event must start in the future');
  const event = await uniqueCode(() =>
    Event.create({
      ...input,
      availableSeats: input.totalSeats,
      createdBy: userId,
    }),
  );
  return eventDto(event);
}

async function updateEvent(Event, id, fields, now) {
  if (fields.startsAt && fields.startsAt <= now)
    throw new ApiError(400, 'INVALID_START', 'Event must start in the future');
  const filter = { _id: id, ...active, startsAt: { $gt: now } };
  const sensitiveEdits = Object.fromEntries(
    restricted.filter((key) => key in fields).map((key) => [key, fields[key]]),
  );
  // A submitted value equal to the stored value does not change restricted metadata.
  if (Object.keys(sensitiveEdits).length)
    filter.$or = [noBookings, sensitiveEdits];
  const event = await uniqueCode(() =>
    Event.findOneAndUpdate(
      filter,
      { $set: fields },
      { new: true, runValidators: true },
    ),
  );
  return checkMutation(Event, id, event);
}

async function deleteEvent(Event, id, now) {
  const result = await Event.updateOne(
    { _id: id, ...active, ...noBookings },
    { $set: { deletedAt: now } },
  );
  if (!result.modifiedCount) await checkMutation(Event, id);
  return { id, deleted: true };
}

async function addSeats(Event, id, seats, now) {
  const event = await Event.findOneAndUpdate(
    {
      _id: id,
      ...active,
      startsAt: { $gt: now },
      totalSeats: { $lte: maxSeats - seats },
    },
    { $inc: { totalSeats: seats, availableSeats: seats } },
    { new: true },
  );
  return checkMutation(Event, id, event);
}

module.exports = {
  active,
  notFound,
  listEvents,
  getEvent,
  createEvent,
  updateEvent,
  deleteEvent,
  addSeats,
};
