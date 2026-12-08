/**
 * authorize middleware factory
 *
 * Usage:  router.get('/route', authenticate, authorize('admin', 'warehouse'), handler)
 *
 * Returns 403 if the authenticated user's role is not in the allowed list.
 * Must be used AFTER authenticate (requires req.user to be set).
 */

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Insufficient permissions' });
    }
    next();
  };
}

module.exports = authorize;
