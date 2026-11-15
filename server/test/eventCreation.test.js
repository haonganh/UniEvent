const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const jwt = require('jsonwebtoken');
const app = require('../index');
const User = require('../models/User');
const Event = require('../models/Event');

test('POST /api/events enforces Organizer access and event validation', async (t) => {
  const secret = randomBytes(32).toString('hex');
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  const organizerId = '507f1f77bcf86cd799439011';
  const attendeeId = '507f1f77bcf86cd799439012';
  t.mock.method(User, 'findById', (id) => ({
    select() { return this; },
    async lean() { return { role: id === organizerId ? 'ORGANIZER' : 'ATTENDEE' }; },
  }));
  const create = t.mock.method(Event, 'create', async (data) => {
    const event = new Event(data);
    await event.validate();
    return event;
  });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');

  const tokenFor = (id) => jwt.sign({}, secret, { subject: id, expiresIn: '1h' });
  const organizerToken = tokenFor(organizerId);
  const valid = {
    title: '  Campus Web Workshop  ',
    description: 'Build a small React app.',
    mode: 'OFFLINE',
    location: 'Room B201',
    capacity: 35,
    registrationDeadline: '2027-03-07T18:00:00+07:00',
    startAt: '2027-03-08T09:00:00+07:00',
    endAt: '2027-03-08T11:00:00+07:00',
  };

  async function request(data, token) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/events', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(data),
    });
    return { status: response.status, body: await response.json() };
  }

  await t.test('unauthenticated users and Attendees cannot create events', async () => {
    assert.equal((await request(valid)).status, 401);
    assert.equal((await request(valid, tokenFor(attendeeId))).status, 403);
    assert.equal(create.mock.callCount(), 0);
  });

  await t.test('invalid data is rejected before persistence', async () => {
    const invalidFields = [
      { title: ' ' }, { description: 12 }, { location: null }, { mode: 'HYBRID' },
      { capacity: 0 }, { capacity: 1.5 }, { capacity: '35' },
      { startAt: '2027-03-08T09:00:00' }, { startAt: '2027-02-30T09:00:00Z' },
      { endAt: valid.startAt }, { registrationDeadline: valid.endAt },
    ];
    for (const fields of invalidFields) {
      assert.equal((await request({ ...valid, ...fields }, organizerToken)).status, 400, JSON.stringify(fields));
    }
    assert.equal(create.mock.callCount(), 0);
  });

  await t.test('Organizer creates a published event with server-controlled ownership and counts', async () => {
    const result = await request({
      ...valid, organizerId: attendeeId, reservedCount: 20, status: 'HIDDEN', seedKey: 'ignored',
    }, organizerToken);
    assert.equal(result.status, 201);
    assert.equal(create.mock.callCount(), 1);
    assert.equal(result.body.title, 'Campus Web Workshop');
    assert.equal(result.body.startAt, '2027-03-08T02:00:00.000Z');
    assert.equal(result.body.organizerId, organizerId);
    assert.equal(result.body.reservedCount, 0);
    assert.equal(result.body.status, 'PUBLISHED');
    assert.equal(result.body.seedKey, undefined);
    assert.match(result.body._id, /^[a-f\d]{24}$/);
  });
});
