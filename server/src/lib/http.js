const { z } = require('zod');

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function ok(res, data, status = 200, meta = {}) {
  return res.status(status).json({ success: true, data, meta });
}

function validate(source, schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      throw new ApiError(400, 'INVALID_INPUT', `Invalid request ${source}`);
    }
    req.input ??= {};
    req.input[source] = result.data;
    next();
  };
}

const idParams = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) }).strict();
const queryInteger = (max) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(0).max(max));
const pagination = z.object({
  page: queryInteger(10_000)
    .refine((n) => n >= 1)
    .default('1'),
  limit: queryInteger(50)
    .refine((n) => n >= 1)
    .default('20'),
});

async function list(Model, filter, { page, limit }, sort, map) {
  const [items, total] = await Promise.all([
    Model.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Model.countDocuments(filter),
  ]);
  return {
    data: items.map(map),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

module.exports = {
  ApiError,
  ok,
  validate,
  idParams,
  queryInteger,
  pagination,
  list,
};
