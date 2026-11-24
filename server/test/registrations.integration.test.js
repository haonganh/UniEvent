const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { test } = require('node:test');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { io: connectSocket } = require('socket.io-client');
const app = require('../index');
const { attachQuestionRealtime } = require('../lib/questionRealtime');
const Event = require('../models/Event');
const Registration = require('../models/Registration');
const User = require('../models/User');
const Question = require('../models/Question');
const QuestionVote = require('../models/QuestionVote');

const port = process.env.UNIEVENT_TEST_MONGODB_PORT;
test('Registration rules against MongoDB', { skip: !port, timeout: 30000 }, async (t) => {
  assert.match(port, /^\d{1,5}$/);
  const dbName = 'unievent_test_registration_' + randomUUID().replaceAll('-', '');
  await mongoose.connect('mongodb://127.0.0.1:' + port, { dbName, serverSelectionTimeoutMS: 4000 });
  let server;
  let realtime;
  t.after(async () => {
    try {
      if (realtime) await realtime.close();
      assert.equal(mongoose.connection.name, dbName);
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  await Registration.init();
  await QuestionVote.init();
  const secret = randomBytes(32).toString('hex');
  process.env.JWT_SECRET = secret;
  const [first, second, organizer] = await User.create([
    { name: 'First', email: 'first@example.test', passwordHash: 'unused', role: 'ATTENDEE' },
    { name: 'Second', email: 'second@example.test', passwordHash: 'unused', role: 'ATTENDEE' },
    { name: 'Organizer', email: 'organizer@example.test', passwordHash: 'unused', role: 'ORGANIZER' },
  ]);
  const token = (user) => jwt.sign({}, secret, { subject: user.id, expiresIn: '1h' });

  server = createServer(app);
  realtime = attachQuestionRealtime(server, app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  async function request(method, id, user) {
    const suffix = method === 'POST' ? '/registrations' : '/registration';
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/events/' + id + suffix, {
      method,
      headers: user ? { Authorization: 'Bearer ' + token(user) } : {},
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json() };
  }

  async function myTickets(user) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/me/registrations', {
      headers: user ? { Authorization: 'Bearer ' + token(user) } : {},
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json(), cacheControl: response.headers.get('cache-control') };
  }

  async function checkIn(event, ticketCode, user) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/events/' + event.id + '/checkins', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(user ? { Authorization: 'Bearer ' + token(user) } : {}),
      },
      body: JSON.stringify({ ticketCode }),
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json(), cacheControl: response.headers.get('cache-control') };
  }

  const date = (minutes) => new Date(Date.now() + minutes * 60000);
  const makeEvent = (fields = {}) => Event.create({
    title: 'Campus workshop',
    description: 'A temporary event for API testing.',
    mode: 'OFFLINE',
    location: 'Room B201',
    startAt: date(60),
    endAt: date(120),
    registrationDeadline: date(30),
    capacity: 1,
    organizerId: organizer._id,
    ...fields,
  });
  const reservedCount = async (event) => (await Event.findById(event.id).lean()).reservedCount;

  await t.test('event feedback is stored once per checked-in attendee and only the owner sees the results', async () => {
    const event = await makeEvent({ startAt: date(-90), endAt: date(-30), registrationDeadline: date(-120) });
    await Registration.create([
      { eventId: event._id, userId: first._id, status: 'CHECKED_IN', registeredAt: date(-100) },
      { eventId: event._id, userId: second._id, status: 'CHECKED_IN', registeredAt: date(-100) },
    ]);
    const otherOrganizer = await User.create({
      name: 'Other organizer', email: 'feedback-owner@example.test', passwordHash: 'unused', role: 'ORGANIZER',
    });
    async function feedback(user, body) {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/events/' + event.id + '/feedback', {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer ' + token(user), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      return { status: response.status, body: await response.json() };
    }
    const submissions = await Promise.all([
      feedback(first, { rating: 4, comment: 'Useful examples.' }),
      feedback(first, { rating: 4, comment: 'Useful examples.' }),
    ]);
    assert.deepEqual(submissions.map((response) => response.status).sort(), [201, 409]);
    assert.equal((await feedback(second, { rating: 2 })).status, 201);
    assert.equal((await feedback(otherOrganizer)).status, 404);
    const result = await feedback(organizer);
    assert.equal(result.status, 200);
    assert.equal(result.body.count, 2);
    assert.equal(result.body.average, 3);
    assert.equal(result.body.comments.length, 1);
    assert.deepEqual(Object.keys(result.body.comments[0]).sort(), ['comment', 'rating', 'submittedAt']);
    assert.equal(result.body.comments[0].comment, 'Useful examples.');
    const ticket = (await myTickets(first)).body.find(({ eventId }) => eventId === event.id);
    assert.equal(ticket.hasFeedback, true);
    assert.equal(ticket.feedback, undefined);
  });

  await t.test('public browsing filters across pages and uses the same availability rules as registration', async () => {
    const search = 'Browse [campus]';
    const sameStart = date(90);
    const fixtures = await Event.create(Array.from({ length: 10 }, (_, index) => ({
      title: search + ' ' + index,
      description: 'Event browsing fixture.',
      location: 'Test venue',
      mode: 'ONLINE',
      capacity: 2,
      startAt: sameStart,
      endAt: date(150),
      registrationDeadline: date(30),
    })));
    await makeEvent({ title: search + ' hidden', status: 'HIDDEN', mode: 'ONLINE' });
    await makeEvent({ title: search + ' in person' });
    await makeEvent({ title: search + ' full', mode: 'ONLINE', capacity: 1, reservedCount: 1 });
    await makeEvent({ title: search + ' closed', mode: 'ONLINE', registrationDeadline: date(-5) });
    await makeEvent({ title: search + ' started', mode: 'ONLINE', startAt: date(-1) });

    async function browse(query) {
      const url = 'http://127.0.0.1:' + server.address().port + '/api/events' + (query ? '?' + query : '');
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      return { status: response.status, body: await response.json() };
    }
    const params = new URLSearchParams({ q: search.toUpperCase(), mode: 'ONLINE', available: 'true' });
    const firstPage = (await browse(params)).body;
    assert.equal(firstPage.page, 1);
    assert.equal(firstPage.hasNextPage, true);
    assert.deepEqual(firstPage.events.map(event => event._id), fixtures.slice(0, 9).map(event => event.id));
    params.set('page', '2');
    const secondPage = (await browse(params)).body;
    assert.deepEqual(secondPage.events.map(event => event._id), [fixtures[9].id]);
    assert.equal(secondPage.hasNextPage, false);
    params.set('page', '1');
    params.set('from', sameStart.toISOString());
    params.set('until', new Date(sameStart.valueOf() + 1).toISOString());
    assert.equal((await browse(params)).body.events.length, 9);
    params.delete('from');
    params.set('until', sameStart.toISOString());
    assert.deepEqual((await browse(params)).body.events, []);
    assert.deepEqual((await browse('q=.*')).body.events, []);
    assert.ok(Array.isArray((await browse()).body));
    for (const query of ['page=1e2', 'page=1&page=2', 'available=yes', 'mode=MIXED', 'from=2027-02-30T00%3A00Z', 'q=a&q=b']) {
      assert.equal((await browse(query)).status, 400);
    }
  });

  function socketFor(context, eventId, accessToken) {
    const socket = connectSocket('http://127.0.0.1:' + server.address().port, {
      auth: { eventId, token: accessToken },
      reconnection: false,
      autoConnect: false,
      timeout: 1500,
    });
    context.after(() => socket.disconnect());
    const connected = new Promise((resolve, reject) => {
      socket.once('connect', () => resolve(socket));
      socket.once('connect_error', reject);
    });
    socket.connect();
    return connected;
  }

  await t.test('realtime Q&A authenticates participants and confines them to the requested event room', async (context) => {
    const event = await makeEvent();
    const other = await makeEvent();
    const expiredToken = jwt.sign({}, secret, { subject: first.id, expiresIn: -1 });
    await assert.rejects(socketFor(context, event.id), /Authentication required/);
    await assert.rejects(socketFor(context, event.id, expiredToken), /Authentication required/);
    await assert.rejects(socketFor(context, event.id, token(second)), /Q&A access unavailable/);
    assert.equal((await request('POST', event.id, first)).status, 201);
    const attendeeSocket = await socketFor(context, event.id, token(first));
    const organizerSocket = await socketFor(context, event.id, token(organizer));
    const otherSocket = await socketFor(context, other.id, token(organizer));

    const updates = [attendeeSocket, organizerSocket].map((socket) => once(socket, 'qa:changed', { signal: AbortSignal.timeout(1500) }));
    let crossEventUpdates = 0;
    otherSocket.on('qa:changed', () => crossEventUpdates++);
    app.get('questionRealtime').publish(event.id);
    assert.deepEqual(await Promise.all(updates), [[], []]);
    const otherUpdate = once(otherSocket, 'qa:changed', { signal: AbortSignal.timeout(1500) });
    app.get('questionRealtime').publish(other.id);
    await otherUpdate;
    assert.equal(crossEventUpdates, 1);
  });

  async function questions(method, id, user, content, query = '') {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/events/' + id + '/questions' + query, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(user ? { Authorization: 'Bearer ' + token(user) } : {}),
      },
      ...(content === undefined ? {} : { body: JSON.stringify({ content, status: 'ANSWERED', userId: second.id }) }),
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json(), cacheControl: response.headers.get('cache-control') };
  }

  await t.test('event cancellation is owner-only, revokes tickets and preserves history', async (context) => {
    const event = await makeEvent({ capacity: 2, mode: 'ONLINE', location: 'Private meeting link' });
    const other = await makeEvent();
    const started = await makeEvent({ startAt: date(-15), registrationDeadline: date(-60) });
    const otherOrganizer = await User.create({
      name: 'Another organizer', email: 'cancellation-owner@example.test', passwordHash: 'unused', role: 'ORGANIZER',
    });
    const firstTicket = await request('POST', event.id, first);
    assert.equal(firstTicket.status, 201);
    assert.equal((await checkIn(event, firstTicket.body.ticketCode, organizer)).status, 200);
    assert.equal((await request('POST', other.id, first)).status, 201);

    async function manage(path, user, method = 'GET', body) {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
        method,
        headers: {
          ...(user ? { Authorization: 'Bearer ' + token(user) } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      return { status: response.status, body: await response.json() };
    }
    const base = '/events/' + event.id;
    const cancel = (user = organizer, body = { reason: '  Venue unavailable.  ' }, path = base) =>
      manage(path + '/cancellation', user, 'POST', body);

    assert.equal((await cancel(null)).status, 401);
    assert.equal((await cancel(first)).status, 403);
    assert.equal((await cancel(otherOrganizer)).status, 404);
    assert.equal((await cancel(organizer, { reason: 42 })).status, 400);
    assert.equal((await cancel(organizer, { reason: 'x'.repeat(301) })).status, 400);
    assert.equal((await cancel(organizer, {}, '/events/' + started.id)).status, 409);

    const socket = await socketFor(context, event.id, token(first));
    const disconnect = once(socket, 'disconnect', { signal: AbortSignal.timeout(5000) });
    const [cancelled, concurrentRegistration] = await Promise.all([
      cancel(), request('POST', event.id, second),
    ]);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, 'CANCELLED');
    assert.equal(cancelled.body.cancellationReason, 'Venue unavailable.');
    assert.equal(cancelled.body.reservedCount, 0);
    assert.ok([201, 404, 409].includes(concurrentRegistration.status));
    await disconnect;
    await assert.rejects(socketFor(context, event.id, token(first)), /Q&A access unavailable/);

    const retry = await cancel(organizer, { reason: 'Replacement reason' });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.cancelledAt, cancelled.body.cancelledAt);
    assert.equal(retry.body.cancellationReason, 'Venue unavailable.');
    assert.equal((await manage(base, organizer, 'PATCH', { status: 'PUBLISHED' })).status, 409);
    assert.equal((await manage(base)).status, 404);
    assert.ok(!(await manage('/events')).body.some(({ _id }) => _id === event.id));
    assert.equal((await request('POST', event.id, second)).status, 404);
    assert.equal((await checkIn(event, firstTicket.body.ticketCode, organizer)).status, 409);
    assert.equal((await questions('GET', event.id, first)).status, 409);
    assert.equal((await manage(base + '/feedback', first, 'POST', { rating: 5 })).status, 409);

    const registrations = await Registration.find({ eventId: event._id }).select('+ticketNonce +ticketCodeHash').lean();
    assert.ok(registrations.every((record) =>
      record.status === 'CANCELLED' && !record.ticketNonce && !record.ticketCodeHash));
    assert.ok(registrations.find((record) => String(record.userId) === first.id).checkedInAt);
    const mine = (await myTickets(first)).body;
    const cancelledTicket = mine.find((ticket) => ticket.eventId === event.id);
    assert.equal(cancelledTicket.status, 'CANCELLED');
    assert.equal(cancelledTicket.ticketCode, null);
    assert.equal(cancelledTicket.event.status, 'CANCELLED');
    assert.equal(cancelledTicket.event.location, null);
    assert.equal(cancelledTicket.event.cancellationReason, 'Venue unavailable.');
    assert.equal(mine.find((ticket) => ticket.eventId === other.id).status, 'CONFIRMED');
    assert.equal((await manage(base + '/registrations', organizer)).status, 200);

    const hidden = await makeEvent({ status: 'HIDDEN' });
    const cancelledHidden = await cancel(organizer, {}, '/events/' + hidden.id);
    assert.equal(cancelledHidden.status, 200);
    assert.equal(cancelledHidden.body.cancellationReason, '');
  });

  await t.test('event questions require registration or event ownership and validate content', async () => {
    const event = await makeEvent({ capacity: 2 });
    assert.equal((await questions('GET', event.id)).status, 401);
    assert.equal((await questions('POST', event.id, first, 'Hello?')).status, 403);
    assert.equal((await questions('GET', event.id, first)).status, 403);
    assert.equal((await questions('GET', 'bad-id', first)).status, 404);
    const empty = await questions('GET', event.id, organizer);
    assert.equal(empty.status, 200);
    assert.equal(empty.cacheControl, 'no-store');
    assert.deepEqual(empty.body.questions, []);
    assert.equal(empty.body.canAsk, false);
    assert.equal((await questions('POST', event.id, organizer, 'Hello?')).status, 403);
    assert.equal((await request('POST', event.id, first)).status, 201);
    for (const value of ['', '   ', 'x'.repeat(1001), 123, {}]) {
      assert.equal((await questions('POST', event.id, first, value)).status, 400);
    }
    const created = await questions('POST', event.id, first, '  What should we prepare?  ');
    assert.equal(created.status, 201);
    assert.equal(created.body.content, 'What should we prepare?');
    assert.equal(created.body.authorName, first.name);
    assert.equal(created.body.status, 'UNANSWERED');
    assert.equal(created.body.userId, undefined);
    assert.equal(created.body.email, undefined);
    const saved = await Question.findById(created.body._id).lean();
    assert.equal(saved.userId.toString(), first.id);
    const listed = await questions('GET', event.id, organizer);
    assert.equal(listed.body.event.title, event.title);
    assert.equal(listed.body.questions[0]._id, created.body._id);
    assert.equal((await questions('GET', event.id, first)).body.canAsk, true);
    const unrelated = await makeEvent({ organizerId: second._id });
    assert.equal((await questions('GET', unrelated.id, organizer)).status, 403);
    assert.equal((await questions('GET', unrelated.id, first)).status, 403);
    assert.equal((await questions('GET', unrelated.id, second)).status, 403);
    assert.equal((await request('DELETE', event.id, first)).status, 200);
    assert.equal((await questions('GET', event.id, first)).status, 403);
    assert.equal((await questions('POST', event.id, first, 'After cancellation?')).status, 403);
  });

  await t.test('checked-in attendees can ask and question pagination stays scoped to the event', async () => {
    const event = await makeEvent();
    const ticket = await request('POST', event.id, first);
    assert.equal((await checkIn(event, ticket.body.ticketCode, organizer)).status, 200);
    assert.equal((await questions('POST', event.id, first, '<script>alert(1)</script>')).status, 201);
    await Question.insertMany(Array.from({ length: 51 }, (_, i) => ({
      eventId: event._id, userId: first._id, content: 'Preparation question ' + i,
    })));
    const pageOne = await questions('GET', event.id, first);
    assert.equal(pageOne.body.questions.length, 50);
    assert.ok(pageOne.body.nextCursor);
    const pageTwo = await questions('GET', event.id, first, undefined, '?before=' + pageOne.body.nextCursor);
    assert.equal(pageTwo.body.questions.length, 2);
    assert.equal(pageTwo.body.nextCursor, null);
    assert.equal(new Set([...pageOne.body.questions, ...pageTwo.body.questions].map(q => q._id)).size, 52);
    assert.equal((await questions('GET', event.id, first, undefined, '?before=invalid')).status, 400);
  });

  async function vote(questionId, user) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/questions/' + questionId + '/votes', {
      method: 'POST',
      headers: user ? { Authorization: 'Bearer ' + token(user) } : {},
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json(), cacheControl: response.headers.get('cache-control') };
  }

  async function markStatus(questionId, user, payload) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/questions/' + questionId + '/status', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(user ? { Authorization: 'Bearer ' + token(user) } : {}),
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json(), cacheControl: response.headers.get('cache-control') };
  }

  await t.test('question, vote and answer writes notify the event and cancellation removes the attendee', async (context) => {
    const event = await makeEvent();
    assert.equal((await request('POST', event.id, first)).status, 201);
    const organizerSocket = await socketFor(context, event.id, token(organizer));
    const attendeeSocket = await socketFor(context, event.id, token(first));
    async function expectUpdate(action) {
      const seen = [organizerSocket, attendeeSocket].map(socket => once(socket, 'qa:changed', {
        signal: AbortSignal.timeout(1500),
      }));
      const [response, ...packets] = await Promise.all([action(), ...seen]);
      assert.deepEqual(packets, [[], []]);
      return response;
    }

    const added = await expectUpdate(() => questions('POST', event.id, first, 'Will slides be shared?'));
    assert.equal(added.status, 201);
    assert.equal((await expectUpdate(() => vote(added.body._id, first))).status, 201);
    assert.equal((await expectUpdate(() => markStatus(added.body._id, organizer, { status: 'ANSWERED' }))).status, 200);
    const disconnected = once(attendeeSocket, 'disconnect', { signal: AbortSignal.timeout(1500) });
    const [cancelled, [reason]] = await Promise.all([request('DELETE', event.id, first), disconnected]);
    assert.equal(cancelled.status, 200);
    assert.equal(reason, 'io server disconnect');
    assert.equal(organizerSocket.connected, true);
    await assert.rejects(socketFor(context, event.id, token(first)), /Q&A access unavailable/);
  });

  await t.test('only the owning Organizer can mark answers; updates are validated and repeatable', async () => {
    const event = await makeEvent();
    assert.equal((await request('POST', event.id, first)).status, 201);
    const created = (await questions('POST', event.id, first, 'Can we review the slides?')).body;
    const original = await Question.findById(created._id).lean();
    assert.equal((await markStatus(created._id, undefined, { status: 'ANSWERED' })).status, 401);
    assert.equal((await markStatus(created._id, first, { status: 'ANSWERED' })).status, 403);
    const outsider = await User.create({ name: 'Status Test Organizer', email: 'status-organizer@example.test', passwordHash: 'unused', role: 'ORGANIZER' });
    assert.equal((await markStatus(created._id, outsider, { status: 'ANSWERED' })).status, 404);
    assert.equal((await markStatus('bad-id', organizer, { status: 'ANSWERED' })).status, 404);
    assert.equal((await markStatus(new mongoose.Types.ObjectId().toString(), organizer, { status: 'ANSWERED' })).status, 404);
    for (const payload of [undefined, {}, { status: 'answered' }, { status: 123 }, { status: {} }]) {
      assert.equal((await markStatus(created._id, organizer, payload)).status, 400);
    }
    const updated = await markStatus(created._id, organizer, { status: 'ANSWERED', content: 'Changed', userId: second.id });
    assert.deepEqual(updated, { status: 200, body: { _id: created._id, status: 'ANSWERED' }, cacheControl: 'no-store' });
    assert.equal((await markStatus(created._id, organizer, { status: 'ANSWERED' })).status, 200);
    const stored = await Question.findById(created._id).lean();
    assert.equal(stored.status, 'ANSWERED');
    assert.equal(stored.content, original.content);
    assert.equal(stored.userId.toString(), first.id);
    assert.equal((await questions('GET', event.id, first)).body.questions[0].status, 'ANSWERED');
    assert.equal((await markStatus(created._id, organizer, { status: 'UNANSWERED' })).body.status, 'UNANSWERED');
    await User.updateOne({ _id: outsider._id }, { role: 'ATTENDEE' });
    assert.equal((await markStatus(created._id, outsider, { status: 'ANSWERED' })).status, 403);
  });

  await t.test('voting is restricted to attendees and enforces one vote under concurrent requests', async () => {
    const event = await makeEvent({ capacity: 2 });
    const firstTicket = await request('POST', event.id, first);
    const question = (await questions('POST', event.id, first, 'What should we bring?')).body;
    assert.equal((await vote(question._id)).status, 401);
    assert.equal((await vote(question._id, organizer)).status, 403);
    assert.equal((await vote(question._id, second)).status, 403);
    assert.equal((await vote('bad-id', first)).status, 404);
    assert.equal((await vote(new mongoose.Types.ObjectId().toString(), first)).status, 404);
    const concurrent = await Promise.all([vote(question._id, first), vote(question._id, first)]);
    assert.deepEqual(concurrent.map(result => result.status).sort(), [201, 409]);
    assert.equal(concurrent.find(result => result.status === 201).cacheControl, 'no-store');
    assert.equal(await QuestionVote.countDocuments({ questionId: question._id }), 1);
    assert.equal((await request('POST', event.id, second)).status, 201);
    assert.deepEqual((await vote(question._id, second)).body, { questionId: question._id, voteCount: 2, hasVoted: true });
    assert.equal((await request('DELETE', event.id, second)).status, 200);
    assert.equal((await vote(question._id, second)).status, 403);
    assert.equal((await request('POST', event.id, second)).status, 201);
    assert.equal((await vote(question._id, second)).status, 409);
    assert.equal((await checkIn(event, firstTicket.body.ticketCode, organizer)).status, 200);
    const another = (await questions('POST', event.id, first, 'Is a laptop required?')).body;
    assert.equal((await vote(another._id, first)).status, 201);
    const otherEvent = await makeEvent();
    const unrelated = await Question.create({ eventId: otherEvent._id, userId: second._id, content: 'Other event?' });
    assert.equal((await vote(unrelated.id, first)).status, 403);
  });

  await t.test('vote sorting ranks the whole event, paginates ties and returns personal vote state without voter identities', async () => {
    const event = await makeEvent({ capacity: 2 });
    assert.equal((await request('POST', event.id, first)).status, 201);
    assert.equal((await request('POST', event.id, second)).status, 201);
    const entries = await Question.insertMany(Array.from({ length: 53 }, (_, i) => ({
      eventId: event._id, userId: first._id, content: 'Question number ' + i,
    })));
    for (const [index, user] of [[0, first], [0, second], [1, first], [52, first]]) {
      assert.equal((await vote(entries[index].id, user)).status, 201);
    }
    const initial = await questions('GET', event.id, first, undefined, '?sort=votes');
    assert.equal(initial.status, 200);
    assert.deepEqual(initial.body.questions.slice(0, 3).map(q => q._id), [entries[0].id, entries[52].id, entries[1].id]);
    assert.deepEqual(initial.body.questions.slice(0, 3).map(q => q.voteCount), [2, 1, 1]);
    assert.equal(initial.body.questions[0].hasVoted, true);
    assert.equal(initial.body.questions[0].votes, undefined);
    assert.equal(initial.body.questions[0].userId, undefined);
    const remaining = await questions('GET', event.id, first, undefined, '?sort=votes&before=' + encodeURIComponent(initial.body.nextCursor));
    assert.equal(remaining.body.questions.length, 3);
    assert.equal(remaining.body.nextCursor, null);
    assert.equal(new Set([...initial.body.questions, ...remaining.body.questions].map(q => q._id)).size, 53);
    const secondList = await questions('GET', event.id, second, undefined, '?sort=votes');
    assert.equal(secondList.body.questions[0].hasVoted, true);
    assert.equal(secondList.body.questions[1].hasVoted, false);
    const newest = await questions('GET', event.id, organizer, undefined, '?sort=newest');
    assert.equal(newest.body.questions[0]._id, entries[52].id);
    assert.equal(newest.body.questions[0].hasVoted, false);
    assert.equal((await questions('GET', event.id, first, undefined, '?sort=invalid')).status, 400);
    assert.equal((await questions('GET', event.id, first, undefined, '?sort=votes&before=invalid')).status, 400);
  });

  await t.test('only an attendee can register and hidden or missing events are unavailable', async () => {
    const hidden = await makeEvent({ status: 'HIDDEN' });
    assert.equal((await request('POST', hidden.id)).status, 401);
    assert.equal((await request('POST', hidden.id, organizer)).status, 403);
    assert.equal((await request('POST', hidden.id, first)).status, 404);
    assert.equal((await request('POST', 'bad-id', first)).status, 404);
    assert.equal(await reservedCount(hidden), 0);
  });

  await t.test('rejects full, duplicate and closed registrations; reuses cancelled records', async () => {
    const event = await makeEvent();
    const created = await request('POST', event.id, first);
    assert.equal(created.status, 201);
    assert.equal(created.body.status, 'CONFIRMED');
    assert.match(created.body.ticketCode, /^[A-F0-9]{4}(?:-[A-F0-9]{4}){3}$/);
    assert.equal(await reservedCount(event), 1);
    assert.match((await request('POST', event.id, first)).body.message, /already registered/);
    const full = await request('POST', event.id, second);
    assert.equal(full.status, 409);
    assert.match(full.body.message, /full/);
    assert.equal((await request('DELETE', event.id, second)).status, 404);
    const cancelled = await request('DELETE', event.id, first);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, 'CANCELLED');
    assert.equal(cancelled.body.ticketCode, null);
    assert.equal((await request('DELETE', event.id, first)).status, 404);
    assert.equal(await reservedCount(event), 0);
    const again = await request('POST', event.id, first);
    assert.equal(again.status, 201);
    assert.equal(again.body._id, created.body._id);
    assert.notEqual(again.body.ticketCode, created.body.ticketCode);
    assert.equal(again.body.cancelledAt, null);
    assert.equal(await Registration.countDocuments({ eventId: event.id }), 1);
    assert.equal(await reservedCount(event), 1);
    const closed = await makeEvent({ registrationDeadline: date(-1) });
    assert.equal((await request('POST', closed.id, first)).status, 409);
    assert.equal(await reservedCount(closed), 0);
  });

  await t.test('My Tickets returns only the current attendee tickets and never exposes stored ticket fields', async () => {
    const event = await makeEvent({ capacity: 2 });
    const created = await request('POST', event.id, first);
    const other = await request('POST', event.id, second);
    assert.equal(created.status, 201);
    assert.equal(other.status, 201);
    const mine = await myTickets(first);
    assert.equal(mine.status, 200);
    assert.equal(mine.cacheControl, 'no-store');
    const sameEvent = mine.body.filter((ticket) => ticket.eventId === event.id);
    assert.equal(sameEvent.length, 1);
    assert.equal(sameEvent[0]._id, created.body._id);
    assert.equal(sameEvent[0].ticketCode, created.body.ticketCode);
    assert.equal(sameEvent[0].event.title, event.title);
    assert.equal(sameEvent[0].ticketCodeHash, undefined);
    assert.equal(sameEvent[0].ticketNonce, undefined);
    const inDb = await Registration.findById(created.body._id).select('+ticketCodeHash').lean();
    assert.equal(inDb.ticketCodeHash, require('../lib/ticketCode').hashTicketCode(created.body.ticketCode));
    assert.equal((await myTickets()).status, 401);
    assert.equal((await myTickets(organizer)).status, 403);
    assert.equal((await request('DELETE', event.id, first)).status, 200);
    const cancelled = (await myTickets(first)).body.find((ticket) => ticket._id === created.body._id);
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(cancelled.ticketCode, null);
    assert.equal(cancelled.event.location, null);
    const cancelledInDb = await Registration.findById(created.body._id).select('+ticketNonce +ticketCodeHash').lean();
    assert.equal(cancelledInDb.ticketCodeHash, undefined);
    assert.equal(cancelledInDb.ticketNonce, undefined);
  });

  await t.test('can cancel before start after hiding, but not after start', async () => {
    const hidden = await makeEvent();
    assert.equal((await request('POST', hidden.id, first)).status, 201);
    await Event.updateOne({ _id: hidden.id }, { status: 'HIDDEN' });
    assert.equal((await request('DELETE', hidden.id, first)).status, 200);
    assert.equal(await reservedCount(hidden), 0);

    const started = await makeEvent();
    assert.equal((await request('POST', started.id, first)).status, 201);
    await Event.updateOne({ _id: started.id }, { startAt: date(-1) });
    assert.equal((await request('DELETE', started.id, first)).status, 409);
    assert.equal(await reservedCount(started), 1);
  });

  await t.test('simultaneous requests cannot take the same last seat or double-book a user', async () => {
    for (const [capacity, competitor] of [[1, second], [2, first]]) {
      const event = await makeEvent({ capacity });
      const responses = await Promise.all([request('POST', event.id, first), request('POST', event.id, competitor)]);
      assert.deepEqual(responses.map((result) => result.status).sort(), [201, 409]);
      assert.equal(await reservedCount(event), 1);
      assert.equal(await Registration.countDocuments({ eventId: event.id, status: 'CONFIRMED' }), 1);
    }
  });

  await t.test('only the owning Organizer can check in a valid ticket, and simultaneous submissions succeed once', async () => {
    const event = await makeEvent();
    const outsider = await User.create({
      name: 'Other Organizer', email: 'outsider@example.test', passwordHash: 'unused', role: 'ORGANIZER',
    });
    const created = await request('POST', event.id, first);
    assert.equal(created.status, 201);
    const code = created.body.ticketCode.toLowerCase().replaceAll('-', ' ');
    assert.equal((await checkIn(event, code)).status, 401);
    assert.equal((await checkIn(event, code, first)).status, 403);
    assert.equal((await checkIn(event, code, outsider)).status, 404);
    assert.equal((await checkIn(event, 'bad', organizer)).status, 400);

    const outcomes = await Promise.all([checkIn(event, code, organizer), checkIn(event, code, organizer)]);
    assert.deepEqual(outcomes.map((result) => result.status).sort(), [200, 409]);
    const success = outcomes.find((result) => result.status === 200);
    assert.equal(success.body.status, 'CHECKED_IN');
    assert.equal(success.body.eventId, event.id);
    assert.equal(success.body.attendeeName, first.name);
    assert.equal(success.body.ticketCodeHash, undefined);
    assert.equal(success.cacheControl, 'no-store');
    const record = await Registration.findById(created.body._id).lean();
    assert.equal(record.checkedInAt.toISOString(), success.body.checkedInAt);
    assert.equal(await reservedCount(event), 1);
    assert.equal((await request('DELETE', event.id, first)).status, 409);
    const ticket = (await myTickets(first)).body.find(({ _id }) => _id === created.body._id);
    assert.equal(ticket.status, 'CHECKED_IN');
    assert.equal(ticket.ticketCode, null);
  });

  await t.test('tickets for another event and cancelled tickets are rejected', async () => {
    const event = await makeEvent();
    const other = await makeEvent();
    const created = await request('POST', event.id, first);
    assert.equal(created.status, 201);
    assert.equal((await checkIn(other, created.body.ticketCode, organizer)).status, 404);
    assert.equal((await request('DELETE', event.id, first)).status, 200);
    assert.equal((await checkIn(event, created.body.ticketCode, organizer)).status, 404);
  });

  await t.test('attendance stats are private, event-specific and exclude cancellations', async () => {
    const event = await makeEvent({ capacity: 2 });
    const other = await makeEvent({ organizerId: first._id });
    async function stats(target, user) {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/events/' + target.id + '/stats', {
        headers: user ? { Authorization: 'Bearer ' + token(user) } : {},
        signal: AbortSignal.timeout(5000),
      });
      return { status: response.status, body: await response.json(), cacheControl: response.headers.get('cache-control') };
    }

    assert.equal((await stats(event)).status, 401);
    assert.equal((await stats(event, first)).status, 403);
    assert.equal((await stats(other, organizer)).status, 404);
    assert.deepEqual(await stats(event, organizer), {
      status: 200,
      body: { activeRegistrations: 0, checkedIn: 0, attendanceRate: 0 },
      cacheControl: 'no-store',
    });

    const firstTicket = await request('POST', event.id, first);
    assert.equal(firstTicket.status, 201);
    assert.equal((await request('POST', event.id, second)).status, 201);
    assert.equal((await request('POST', other.id, second)).status, 201);
    assert.equal((await checkIn(event, firstTicket.body.ticketCode, organizer)).status, 200);
    assert.deepEqual((await stats(event, organizer)).body, {
      activeRegistrations: 2, checkedIn: 1, attendanceRate: 50,
    });

    assert.equal((await request('DELETE', event.id, second)).status, 200);
    assert.deepEqual((await stats(event, organizer)).body, {
      activeRegistrations: 1, checkedIn: 1, attendanceRate: 100,
    });
  });

  await t.test('registration roster is private, searchable, filtered and paginated', async () => {
    const event = await makeEvent({ capacity: 2 });
    const other = await makeEvent({ organizerId: first._id });
    async function roster({ eventId = event.id, user = organizer, query = '', csv = false } = {}) {
      const suffix = csv ? '/registrations.csv' : '/registrations';
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/events/' + eventId + suffix + query, {
        headers: user ? { Authorization: 'Bearer ' + token(user) } : {},
        signal: AbortSignal.timeout(5000),
      });
      if (csv) return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) };
      return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
    }

    assert.equal((await roster({ user: null })).status, 401);
    assert.equal((await roster({ user: first })).status, 403);
    assert.equal((await roster({ eventId: other.id })).status, 404);
    assert.deepEqual((await roster()).body, { registrations: [], page: 1, hasNextPage: false });
    for (const query of ['?status=OTHER', '?page=0', '?page=1e2', '?q=a&q=b']) {
      assert.equal((await roster({ query })).status, 400);
    }

    const checked = await request('POST', event.id, first);
    await request('POST', event.id, second);
    assert.equal((await checkIn(event, checked.body.ticketCode, organizer)).status, 200);
    assert.equal((await request('DELETE', event.id, second)).status, 200);
    await Event.updateOne({ _id: event._id }, { status: 'HIDDEN' });
    const matched = await roster({ query: '?q=FIRST%40EXAMPLE&status=CHECKED_IN' });
    assert.equal(matched.status, 200);
    assert.equal(matched.cache, 'no-store');
    const [row] = matched.body.registrations;
    assert.deepEqual(Object.keys(row).sort(), ['_id', 'checkedInAt', 'email', 'name', 'registeredAt', 'status']);
    assert.equal(row.email, first.email);
    assert.equal(row.status, 'CHECKED_IN');
    assert.ok(Date.parse(row.checkedInAt));
    assert.equal((await roster({ query: '?q=Sec&status=CANCELLED' })).body.registrations[0].email, second.email);
    assert.deepEqual((await roster({ query: '?q=.*' })).body.registrations, []);

    await Registration.insertMany(Array.from({ length: 24 }, () => ({
      eventId: event._id, userId: new mongoose.Types.ObjectId(), status: 'CANCELLED', registeredAt: date(-60),
    })));
    const firstPage = (await roster()).body;
    const secondPage = (await roster({ query: '?page=2' })).body;
    assert.equal(firstPage.registrations.length, 25);
    assert.equal(firstPage.hasNextPage, true);
    assert.equal(secondPage.registrations.length, 1);
    assert.equal(secondPage.registrations[0].email, null);
    assert.equal(secondPage.hasNextPage, false);
    assert.equal(new Set([...firstPage.registrations, ...secondPage.registrations].map(row => row._id)).size, 26);

    assert.equal((await roster({ csv: true, user: null })).status, 401);
    assert.equal((await roster({ csv: true, user: first })).status, 403);
    assert.equal((await roster({ csv: true, eventId: other.id })).status, 404);
    assert.equal((await roster({ csv: true, query: '?status=INVALID' })).status, 400);
    const name = '=Nguyễn, "An"';
    await User.updateOne({ _id: first._id }, { name });
    const allCsv = await roster({ csv: true, query: '?page=2' });
    assert.equal(allCsv.status, 200);
    assert.match(allCsv.headers.get('content-type'), /^text\/csv;\s*charset=utf-8$/i);
    assert.equal(allCsv.headers.get('content-disposition').replaceAll('"', ''), 'attachment; filename=registrations-' + event.id + '.csv');
    assert.equal(allCsv.headers.get('cache-control'), 'no-store');
    assert.deepEqual([...allCsv.bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    const rows = allCsv.bytes.toString('utf8').trimEnd().split('\r\n');
    assert.equal(rows.length, 27);
    assert.equal(rows[0], '\uFEFF"Name","Email","Status","Registered at (UTC)","Checked in at (UTC)"');
    const filter = await roster({ csv: true, query: '?status=CHECKED_IN&q=' + encodeURIComponent('nguyễn') });
    const selected = filter.bytes.toString('utf8').trimEnd().split('\r\n');
    assert.equal(selected.length, 2);
    assert.ok(selected[1].startsWith("\"'=Nguyễn, \"\"An\"\"\",\"" + first.email + '","CHECKED_IN",'));
    assert.ok(selected[1].includes(row.checkedInAt));
    assert.ok(!selected[1].includes(checked.body.ticketCode));
    const empty = await roster({ csv: true, query: '?q=nothing-matches' });
    assert.equal(empty.bytes.toString('utf8').trimEnd(), rows[0]);
  });
});
