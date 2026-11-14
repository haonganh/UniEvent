const User = require('../models/User');

function requireRole(role) {
  return async function checkRole(req, res, next) {
    if (!req.auth?.userId) {
      return res.status(401).json({ message: 'Authentication is required.' });
    }

    let user;
    try {
      user = await User.findById(req.auth.userId).select('role').lean();
    } catch (error) {
      console.error('Unable to verify account permissions:', error.name);
      return res.status(500).json({ message: 'Unable to verify account permissions.' });
    }

    if (!user) {
      return res.status(401).json({ message: 'Account no longer exists.' });
    }
    if (user.role !== role) {
      return res.status(403).json({ message: 'You do not have permission to access this resource.' });
    }

    return next();
  };
}

module.exports = requireRole;
