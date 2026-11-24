const { Server } = require('socket.io');
const { verifyAccessToken } = require('../middleware/requireAuth');
const { questionAccess, QuestionAccessError } = require('./questionAccess');

const eventRoom = (eventId) => 'qa:' + String(eventId).toLowerCase();
const attendeeRoom = (eventId, userId) => eventRoom(eventId) + ':' + String(userId).toLowerCase();

function attachQuestionRealtime(server, app) {
  const io = new Server(server, { serveClient: false });

  io.use(async (socket, next) => {
    const { token, eventId } = socket.handshake.auth;
    let identity;
    try {
      if (typeof token === 'string') identity = verifyAccessToken(token);
    } catch {
      return next(new Error('Authentication required.'));
    }
    if (!identity || !Number.isFinite(identity.exp)) {
      return next(new Error('Authentication required.'));
    }

    try {
      const { event, canAsk } = await questionAccess(eventId, identity.sub);
      if (identity.exp * 1000 <= Date.now()) return next(new Error('Authentication required.'));
      socket.data.qa = { eventId: event._id.toString(), userId: identity.sub, canAsk, exp: identity.exp };
      return next();
    } catch (error) {
      if (!(error instanceof QuestionAccessError)) {
        console.error('Unable to authorize realtime Q&A:', error.name);
      }
      return next(new Error('Q&A access unavailable.'));
    }
  });

  io.on('connection', (socket) => {
    const { eventId, userId, canAsk, exp } = socket.data.qa;
    socket.join(eventRoom(eventId));
    if (canAsk) socket.join(attendeeRoom(eventId, userId));
    const expiry = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, Math.min(exp * 1000 - Date.now(), 2147483647))
    );
    expiry.unref();
    socket.once('disconnect', () => clearTimeout(expiry));
  });

  app.set('questionRealtime', {
    publish(eventId) {
      io.to(eventRoom(eventId)).emit('qa:changed');
    },
    revokeEvent(eventId) {
      io.in(eventRoom(eventId)).disconnectSockets(true);
    },
    revokeAttendee(eventId, userId) {
      io.in(attendeeRoom(eventId, userId)).disconnectSockets(true);
    },
  });
  return io;
}

module.exports = { attachQuestionRealtime };
