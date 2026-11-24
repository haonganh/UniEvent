const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const jwt = require('jsonwebtoken');
const app = require('../index');
const Event = require('../models/Event');
const Registration = require('../models/Registration');
const User = require('../models/User');

test('Event feedback authorizes submissions and keeps aggregate results private', async (t) => {
  const eventId = '507f1f77bcf86cd799439010';
  const owner = '507f1f77bcf86cd799439011';
  const attendee = '507f1f77bcf86cd799439012';
  const otherOrganizer = '507f1f77bcf86cd799439013';
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  const token = (user) => jwt.sign({}, process.env.JWT_SECRET, { subject: user });
  let endAt = new Date(Date.now() + 60_000);
  let ticketStatus = 'CONFIRMED';
  let saved;

  t.mock.method(User, 'findById', (id) => ({
    select() { return this; },
    async lean() { return { role: id === attendee ? 'ATTENDEE' : 'ORGANIZER' }; },
  }));
  t.mock.method(Event, 'findById', (id) => ({
    select() { return this; },
    async lean() { return id === eventId ? { endAt } : null; },
  }));
  t.mock.method(Event, 'exists', async (filter) =>
    filter._id === eventId && filter.organizerId === owner);
  t.mock.method(Registration, 'exists', async (filter) =>
    filter.eventId === eventId && filter.userId === attendee && filter.status === ticketStatus);
  t.mock.method(Registration, 'updateOne', async (filter, update, options) => {
    assert.deepEqual(filter, { eventId, userId: attendee, status: 'CHECKED_IN', feedback: { $exists: false } });
    assert.equal(options.runValidators, true);
    if (saved) return { modifiedCount: 0 };
    saved = update.$set.feedback;
    await new Registration({
      eventId, userId: attendee, status: 'CHECKED_IN', registeredAt: new Date(), feedback: saved,
    }).validate();
    return { modifiedCount: 1 };
  });
  const aggregate = t.mock.method(Registration, 'aggregate', async (pipeline) => {
    assert.equal(String(pipeline[0].$match.eventId), eventId);
    assert.deepEqual(pipeline[1].$facet.comments.at(-1).$project, {
      _id: 0, rating: '$feedback.rating', comment: '$feedback.comment', submittedAt: '$feedback.submittedAt',
    });
    return [saved ? {
      summary: [{ count: 1, average: saved.rating }],
      comments: [saved],
    } : { summary: [], comments: [] }];
  });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');

  async function request(method, user, body) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/events/' + eventId + '/feedback', {
      method,
      headers: {
        ...(user ? { Authorization: 'Bearer ' + token(user) } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  assert.equal((await request('POST', null, { rating: 5 })).status, 401);
  assert.equal((await request('POST', owner, { rating: 5 })).status, 403);
  assert.equal((await request('POST', attendee, { rating: '5' })).status, 400);
  assert.equal((await request('POST', attendee, { rating: 5, comment: 'x'.repeat(501) })).status, 400);
  assert.equal((await request('POST', attendee, { rating: 5 })).status, 403);
  ticketStatus = 'CHECKED_IN';
  assert.equal((await request('POST', attendee, { rating: 5 })).status, 409);
  assert.equal((await request('GET', attendee)).status, 403);
  assert.equal((await request('GET', otherOrganizer)).status, 404);
  assert.equal(aggregate.mock.callCount(), 0);
  assert.deepEqual(await request('GET', owner), { status: 200, body: { count: 0, average: null, comments: [] } });

  endAt = new Date(Date.now() - 60_000);
  const submissions = await Promise.all([
    request('POST', attendee, { rating: 4, comment: '  Great workshop.  ' }),
    request('POST', attendee, { rating: 4, comment: '  Great workshop.  ' }),
  ]);
  assert.deepEqual(submissions.map(({ status }) => status).sort(), [201, 409]);
  assert.equal(submissions.find(({ status }) => status === 409).body.code, 'FEEDBACK_ALREADY_SUBMITTED');
  const results = await request('GET', owner);
  assert.equal(results.status, 200);
  assert.deepEqual(results.body, {
    count: 1, average: 4,
    comments: [{ rating: 4, comment: 'Great workshop.', submittedAt: saved.submittedAt.toISOString() }],
  });
});
