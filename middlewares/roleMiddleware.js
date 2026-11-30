const { forbidden } = require("../core/ErrorObjects");

exports.requireRole = (...allowedRoles) => (req, res, next) => {
  if (!allowedRoles.includes(req.token.role)) {
    return next(forbidden());
  }

  next();
};
