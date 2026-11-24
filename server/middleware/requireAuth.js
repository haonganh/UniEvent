const jwt = require('jsonwebtoken');

function verifyAccessToken(token) {
  const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  if (!payload || typeof payload.sub !== 'string' || !/^[a-f\d]{24}$/i.test(payload.sub)) {
    return null;
  }
  return payload;
}

function requireAuth(req, res, next) {
  const authorization = req.get('Authorization');
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);

  if (!match) {
    return res.status(401).json({
      message: 'A Bearer token is required.',
    });
  }

  let payload;

  try {
    payload = verifyAccessToken(match[1]);
  } catch (error) {
    return res.status(401).json({
      message: 'Invalid or expired authentication token.',
    });
  }

  if (!payload) {
    return res.status(401).json({
      message: 'Invalid authentication token.',
    });
  }

  req.auth = { userId: payload.sub };
  return next();
}

module.exports = requireAuth;
module.exports.verifyAccessToken = verifyAccessToken;
