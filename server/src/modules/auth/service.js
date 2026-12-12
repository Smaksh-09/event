const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const { ApiError } = require('../../lib/http');

const cookieName = 'eventra_token';
const lifetime = 86_400;
const purpose = 'eventra-access';
const cost = 12;
const dummyHash =
  '$2b$12$C6UzMDM.H6dfI/f/IKcEe.5n7etwr0BZeO83BkwAKrj4BD8TKfPbO';
const credentials = z
  .object({
    email: z
      .string()
      .trim()
      .max(254)
      .email()
      .transform((email) => email.toLowerCase()),
    password: z
      .string()
      .min(8)
      .max(72)
      .refine((value) => Buffer.byteLength(value) <= 72),
  })
  .strict();
const registration = credentials.extend({
  name: z.string().trim().min(1).max(100),
});

function publicUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

async function register(User, input) {
  const { password, ...profile } = input;
  const passwordHash = await hashPassword(password);
  try {
    return await User.create({ ...profile, passwordHash, role: 'USER' });
  } catch (error) {
    if (error.code !== 11000) throw error;
    throw new ApiError(409, 'EMAIL_EXISTS', 'Email is already registered');
  }
}

function hashPassword(password) {
  return bcrypt.hash(password, cost);
}

async function login(User, { email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  const valid = await bcrypt.compare(password, user?.passwordHash ?? dummyHash);
  if (!user || !valid)
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  return user;
}

function setSession(res, user, config) {
  const token = jwt.sign({ purpose }, config.JWT_SECRET, {
    algorithm: 'HS256',
    subject: String(user._id),
    expiresIn: lifetime,
  });
  res.cookie(cookieName, token, {
    ...sessionCookieOptions(config),
    maxAge: lifetime * 1000,
  });
}

function sessionCookieOptions(config) {
  return {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: config.COOKIE_CROSS_SITE ? 'none' : 'lax',
    path: '/api',
  };
}

function clearSession(res, config) {
  res.clearCookie(cookieName, sessionCookieOptions(config));
}

function verifiedSubject(req) {
  try {
    const token = jwt.verify(req.cookies[cookieName], req.config.JWT_SECRET, {
      algorithms: ['HS256'],
    });
    if (
      token.purpose === purpose &&
      Number.isInteger(token.exp) &&
      Number.isInteger(token.iat) &&
      typeof token.sub === 'string' &&
      /^[a-f\d]{24}$/i.test(token.sub)
    )
      return token.sub;
  } catch {
    // All invalid sessions use the same public error.
  }
  throw new ApiError(401, 'UNAUTHORIZED', 'Authentication required');
}

module.exports = {
  credentials,
  registration,
  publicUser,
  register,
  login,
  setSession,
  clearSession,
  verifiedSubject,
  hashPassword,
};
