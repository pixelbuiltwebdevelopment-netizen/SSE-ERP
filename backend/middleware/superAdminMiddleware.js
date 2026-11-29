const ApiError = require('../utils/ApiError');

/**
 * Strict Super Admin Access Control Middleware
 * Ensures only authenticated users with the 'super_admin' role can access
 * Billing & Commercial Management endpoints.
 */
const requireSuperAdmin = (req, res, next) => {
  if (!req.user || !req.user.roleId) {
    return next(new ApiError(403, 'Access denied. Authentication role is missing.'));
  }

  const roleKey = String(req.user.roleId.key || '').toLowerCase();
  if (roleKey !== 'super_admin') {
    return next(
      new ApiError(
        403,
        'Access denied. Billing & Commercial Management is restricted to Super Admin users only.'
      )
    );
  }

  next();
};

module.exports = requireSuperAdmin;
