const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const app = require('../index');
const Event = require('../models/Event');

test('GET /api/events/:eventId serves published details to guests', async (t) => {
  const publishedId = '507f1f77bcf86cd799439011';
  const hiddenId = '507f1f77bcf86cd799439012';
  const seedId = '507f1f77bcf86cd799439013';
  const details = {
    title: 'Campus Web Workshop',
    description: 'Build a small React app.',
    startAt: '2027-03-08T02:00:00.000Z',
    endAt: '2027-03-08T04:00:00.000Z',
    mode: 'OFFLINE',
    location: 'Room B201',
    capacity: 35,
    reservedCount: 7,
    registrationDeadline: '2027-03-07T11:00:00.000Z',
  };
  const rows = [
    { _id: publishedId, ...details, status: 'PUBLISHED', organizerId: 'user-id', seedKey: 'internal-key' },
    { _id: hiddenId, ...details, status: 'HIDDEN' },
    { _id: seedId, ...details, status: 'PUBLISHED' },
  ];

  const read = t.mock.method(Event, 'findOne', (filter) => {
    let fields;
    let populate;
    return {
      select(value) { fields = value.split(' '); return this; },
      populate(options) { populate = options; return this; },
      async lean() {
        const row = rows.find((candidate) => Object.entries(filter).every(([key, value]) => candidate[key] === value));
        if (!row) return null;
        const selected = Object.fromEntries(fields.filter((key) => Object.hasOwn(row, key)).map((key) => [key, row[key]]));
        if (selected.organizerId && populate?.path === 'organizerId') {
          assert.equal(populate.select, 'name -_id');
          selected.organizerId = { name: 'Web Club' };
        }
        return selected;
      },
    };
  });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await once(server, 'listening');

  async function request(id) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/events/' + id);
    return { status: response.status, body: await response.json() };
  }

  assert.deepEqual(await request(publishedId), {
    status: 200,
    body: { _id: publishedId, ...details, organizerName: 'Web Club' },
  });
  const seed = await request(seedId);
  assert.equal(seed.status, 200);
  assert.equal(seed.body.organizerName, null);

  const unavailable = { status: 404, body: { message: 'Event not found.' } };
  assert.deepEqual(await request(hiddenId), unavailable);
  assert.deepEqual(await request('507f1f77bcf86cd799439014'), unavailable);
  const calls = read.mock.callCount();
  assert.deepEqual(await request('invalid'), unavailable);
  assert.equal(read.mock.callCount(), calls);
});
