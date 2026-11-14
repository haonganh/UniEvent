const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const app = require('../index');

test('Organizer access uses the current role from the database', async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = randomBytes(32).toString('hex');
  process.env.JWT_SECRET = secret;
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  const organizerId = '507f1f77bcf86cd799439011';
  const attendeeId = '507f1f77bcf86cd799439012';
  const deletedId = '507f1f77bcf86cd799439013';
  const roles = new Map([[organizerId, 'ORGANIZER'], [attendeeId, 'ATTENDEE']]);
  const lookup = t.mock.method(User, 'findById', (id) => ({
    select() { return this; },
    async lean() { return roles.has(id) ? { role: roles.get(id) } : null; },
  }));

  const sign = (id, role, expiresIn = '1h') => jwt.sign(
    { role }, secret, { subject: id, algorithm: 'HS256', expiresIn }
  );
  const organizerToken = sign(organizerId, 'ORGANIZER');
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');

  const request = async (token) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/organizer/access', {
      headers: token ? { Authorization: 'Bearer ' + token } : {},
    });
    return { status: response.status, body: await response.json() };
  };

  await t.test('missing, invalid and expired tokens return 401 before querying users', async () => {
    for (const token of [undefined, 'invalid', sign(organizerId, 'ORGANIZER', -1)]) {
      assert.equal((await request(token)).status, 401);
    }
    assert.equal(lookup.mock.callCount(), 0);
  });
  await t.test('an attendee receives 403', async () => {
    assert.equal((await request(sign(attendeeId, 'ATTENDEE'))).status, 403);
  });
  await t.test('an organizer receives 200', async () => {
    assert.deepEqual(await request(organizerToken), { status: 200, body: { access: 'granted' } });
  });
  await t.test('an account that no longer exists receives 401', async () => {
    assert.equal((await request(sign(deletedId, 'ORGANIZER'))).status, 401);
  });
  await t.test('removing the organizer role takes effect with the existing token', async () => {
    roles.set(organizerId, 'ATTENDEE');
    assert.equal((await request(organizerToken)).status, 403);
  });
});
