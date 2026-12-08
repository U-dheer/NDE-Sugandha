const { getEffectivePermissions } = require('../utils/permissions');
const pool = require('../config/db');

function authorizeSubPerm(permKey) {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    if (req.user.role === 'admin') return next();
    try {
      const perms = await getEffectivePermissions(pool, req.user.id, req.user.role);
      if (!perms.includes(permKey)) {
        return res.status(403).json({ success: false, message: 'Insufficient permissions' });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

module.exports = authorizeSubPerm;
