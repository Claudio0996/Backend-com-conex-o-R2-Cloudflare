const rateLimit = require("express-rate-limit");

const buildLimitResponse = (message) => ({
  success: false,
  message: [message],
  data: {},
});

exports.loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: buildLimitResponse("Muitas tentativas de login. Tente novamente mais tarde."),
});

exports.registerRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: buildLimitResponse("Muitas tentativas de cadastro. Tente novamente mais tarde."),
});
