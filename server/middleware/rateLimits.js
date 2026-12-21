const { rateLimit } = require('express-rate-limit');

const createRateLimit = ({ windowMs, limit, message }) => rateLimit({
  windowMs,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message },
});

const apiRateLimit = createRateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  message: 'Too many requests. Please try again later.',
});

const loginRateLimit = createRateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: 'Too many sign-in attempts. Please wait 15 minutes and try again.',
});

const registrationRateLimit = createRateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  message: 'Too many registration attempts. Please wait an hour and try again.',
});

module.exports = { apiRateLimit, loginRateLimit, registrationRateLimit };
