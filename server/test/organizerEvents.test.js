const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const jwt = require('jsonwebtoken');
const app = require('../index');
const User = require('../models/User');
const Event = require('../models/Event');

test('Organizer lists and edits only their own events', async (t) => {
  const secret = randomBytes(32).toString('hex');
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  const organizer = '507f1f77bcf86cd799439011';
  const other = '507f1f77bcf86cd799439012';
  const attendee = '507f1f77bcf86cd799439013';
  const ownId = '507f1f77bcf86cd799439015';
  const otherId = '507f1f77bcf86cd799439016';
  const template = {
    title: 'Campus workshop',
    status: 'PUBLISHED',
    startAt: new Date('2027-03-08T02:00:00Z'),
    endAt: new Date('2027-03-08T04:00:00Z'),
    registrationDeadline: new Date('2027-03-07T11:00:00Z'),
    capacity: 15,
    reservedCount: 3,
  };
  const rows = [
    { ...template, _id: ownId, organizerId: organizer },
    { ...template, _id: otherId, organizerId: other },
  ];

  const matches = (row, filter) => Object.entries(filter).every(([key, value]) => {
    if (value instanceof Date) return row[key]?.getTime() === value.getTime();
    if (value && typeof value === 'object') return row[key] <= value.$lte;
    return row[key] === value;
  });

  t.mock.method(User, 'findById', (id) => ({
    select() { return this; },
    async lean() { return { role: id === attendee ? 'ATTENDEE' : 'ORGANIZER' }; },
  }));
  t.mock.method(Event, 'find', (filter) => ({
    sort() { return this; },
    async lean() { return rows.filter((row) => matches(row, filter)); },
  }));
  t.mock.method(Event, 'findOne', (filter) => ({
    async lean() {
      const row = rows.find((candidate) => matches(candidate, filter));
      return row ? { ...row } : null;
    },
  }));
  let concurrentChange;
  const write = t.mock.method(Event, 'findOneAndUpdate', async (filter, update) => {
    if (concurrentChange) concurrentChange();
    const row = rows.find((candidate) => matches(candidate, filter));
    return row ? Object.assign(row, update.$set) : null;
  });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');

  async function request(path, id, body) {
    const headers = {};
    if (id) headers.Authorization = 'Bearer ' + jwt.sign({}, secret, { subject: id, expiresIn: '1h' });
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
      method: body === undefined ? 'GET' : 'PATCH',
      headers,
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  const list = '/api/organizer/events';
  const edit = '/api/events/' + ownId;

  await t.test('both endpoints require an Organizer', async () => {
    for (const [id, expected] of [[undefined, 401], [attendee, 403]]) {
      assert.equal((await request(list, id)).status, expected);
      assert.equal((await request(edit, id, { status: 'HIDDEN' })).status, expected);
    }
    assert.equal(write.mock.callCount(), 0);
  });

  await t.test('lists only owned events and rejects edits by another Organizer', async () => {
    const result = await request(list, organizer);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.map((row) => row._id), [ownId]);
    assert.equal((await request(edit, other, { status: 'HIDDEN' })).status, 404);
    assert.equal(write.mock.callCount(), 0);
  });

  await t.test('rejects invalid updates and protects server-managed fields', async () => {
    for (const body of [{}, { status: 'ARCHIVED' }, { organizerId: other }, { reservedCount: 0 },
      { endAt: '2027-03-08T01:00:00Z' }, { startAt: '2027-03-06T02:00:00Z' }]) {
      assert.equal((await request(edit, organizer, body)).status, 400);
    }
    assert.equal((await request('/api/events/invalid', organizer, { status: 'HIDDEN' })).status, 400);
    assert.equal((await request(edit, organizer, { capacity: 2 })).status, 409);
    assert.equal(write.mock.callCount(), 0);
  });

  await t.test('updates only the supplied fields, hides and republishes the event', async () => {
    const changed = await request(edit, organizer, { title: '  Updated workshop  ', status: 'HIDDEN' });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.title, 'Updated workshop');
    assert.equal(changed.body.capacity, 15);
    assert.equal(changed.body.organizerId, organizer);
    assert.equal((await request(list, organizer)).body[0].status, 'HIDDEN');
    assert.deepEqual((await request('/api/events')).body.map((row) => row._id), [otherId]);

    assert.equal((await request(edit, organizer, { status: 'PUBLISHED' })).status, 200);
    assert.deepEqual((await request('/api/events')).body.map((row) => row._id), [ownId, otherId]);
  });

  await t.test('rejects capacity and schedule changes if their validation became stale', async () => {
    try {
      concurrentChange = () => { rows[0].reservedCount = 5; };
      assert.equal((await request(edit, organizer, { capacity: 4 })).status, 409);
      assert.equal(rows[0].capacity, 15);

      concurrentChange = () => { rows[0].endAt = new Date('2027-03-08T03:00:00Z'); };
      assert.equal((await request(edit, organizer, { startAt: '2027-03-08T03:30:00Z' })).status, 409);
      assert.equal(rows[0].startAt.toISOString(), '2027-03-08T02:00:00.000Z');
    } finally {
      concurrentChange = undefined;
    }
  });
});
