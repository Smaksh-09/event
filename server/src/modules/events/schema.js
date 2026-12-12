const { z } = require('zod');
const { pagination, queryInteger } = require('../../lib/http');

const maxSeats = 1_000_000;
const categories = ['concert', 'conference', 'sports', 'theatre', 'other'];
const price = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const date = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));
const seats = z.number().int().min(1).max(maxSeats);
const text = (max) => z.string().trim().min(1).max(max);
const event = z
  .object({
    eventCode: text(40).transform((value) => value.toUpperCase()),
    name: text(160),
    venue: text(160),
    category: z.enum(categories),
    startsAt: date,
    ticketPriceMinor: price,
    description: z.string().trim().max(2000).optional(),
    imageUrl: z
      .string()
      .max(2048)
      .url()
      .refine((value) => /^https?:\/\//i.test(value))
      .optional(),
  })
  .strict();
const sorting = pagination.extend({
  sort: z.enum(['startsAt', '-startsAt']).default('startsAt'),
});
const search = sorting
  .extend({
    name: text(100).optional(),
    venue: text(100).optional(),
    category: z.enum(categories).optional(),
    from: date.optional(),
    to: date.optional(),
    minPriceMinor: queryInteger(Number.MAX_SAFE_INTEGER).optional(),
    maxPriceMinor: queryInteger(Number.MAX_SAFE_INTEGER).optional(),
  })
  .strict()
  .refine(({ from, to }) => !from || !to || from <= to)
  .refine(
    ({ minPriceMinor, maxPriceMinor }) =>
      minPriceMinor === undefined ||
      maxPriceMinor === undefined ||
      minPriceMinor <= maxPriceMinor,
  );

module.exports = {
  maxSeats,
  categories,
  create: event.extend({ totalSeats: seats }),
  edit: event.partial().refine((value) => Object.keys(value).length > 0),
  addSeats: z.object({ seats }).strict(),
  sorting: sorting.strict(),
  search,
};
