# UniEvent API

Run `npm run dev` in this directory. Run `npm test` to check authorization and event management. The registration and Q&A integration tests require a local replica set and are skipped unless `UNIEVENT_TEST_MONGODB_PORT` is set. Tests do not connect to Atlas.

## Swagger API reference

With the backend running, open [Swagger UI](http://127.0.0.1:3000/api/docs/) or download the [OpenAPI 3.0 specification](http://127.0.0.1:3000/api/openapi.json). Use the configured backend port if it differs from 3000.

1. Sign in with **POST /auth/login** in Swagger UI. Use a development account.
2. Copy the returned `accessToken` into **Authorize**. Swagger UI adds the Bearer header.
3. Open an operation, select **Try it out**, enter any required values, and select **Execute**. Use a development event for requests that change data.

The OpenAPI paths are relative to the `/api` server URL, so `/events` in Swagger UI calls `/api/events`. When deploying, open `/api/docs/` on the public backend host and keep `/api/openapi.json` accessible on the same host. For Postman, import `openapi.json` and set the base URL to the backend origin followed by `/api`.

## Organizer access in Postman

1. Call `POST /api/auth/login` using a demo account. Copy the returned `accessToken` into Postman without copying it into a shared request or screenshot.
2. Call `GET http://127.0.0.1:3000/api/organizer/access`. Select **Bearer Token** for the authenticated cases.

| Authorization | Expected result |
| --- | --- |
| No Auth, invalid token, or expired token | 401 Unauthorized |
| Valid token for an Attendee | 403 Forbidden |
| Valid token for an Organizer | 200 OK, `{"access":"granted"}` |

Sign-up always creates an Attendee. To prepare a dedicated Organizer demo account, register it normally, then use the Atlas Data Explorer for the development database `unievent` to find that exact account by email in `users`. Edit only its `role` to `ORGANIZER` and sign in again. Keep a separate Attendee account to test the 403 case.

Protected routes run `requireAuth` before `requireRole('ORGANIZER')`. The role guard reads the current role from MongoDB; an earlier JWT does not preserve Organizer access after the role is removed. Event edits also require the caller to own the event.

## Create an event in Postman

Send `POST http://127.0.0.1:3000/api/events` with an Organizer Bearer token and **Body → raw → JSON**:

```json
{
  "title": "Campus Web Workshop",
  "description": "Build a small React app.",
  "mode": "OFFLINE",
  "location": "Room B201",
  "capacity": 35,
  "registrationDeadline": "2027-03-07T18:00:00+07:00",
  "startAt": "2027-03-08T09:00:00+07:00",
  "endAt": "2027-03-08T11:00:00+07:00"
}
```

Expect `201 Created` with the event, its generated ID, and the Organizer's ID. New events are published and start with zero reservations. Verify the event appears in `GET /api/events`. Retry with an Attendee token for `403 Forbidden`, or change capacity to 0 and use the Organizer token for `400 Bad Request`.

## Manage your events in Postman

1. Send `GET http://127.0.0.1:3000/api/organizer/events` with your Organizer Bearer token. Expect `200 OK` and an array of your own events, including hidden ones.
2. Copy an `_id` from the list. Send `PATCH http://127.0.0.1:3000/api/events/<eventId>` with that ID, the same token, and **Body → raw → JSON**, for example `{"title":"Updated workshop","status":"HIDDEN"}`. Expect `200 OK` and the updated event. Send only the fields you want to change.
3. Confirm the hidden event still appears in your Organizer list and is absent from `GET /api/events`. Send `{"status":"PUBLISHED"}` as a PATCH to make it public again.
4. Repeat the edit with a different Organizer's token. Expect `404 Not Found`, the same response as for a nonexistent event. An Attendee token returns `403 Forbidden`.

Edits use the same field rules as event creation. Capacity cannot fall below the number of reservations. If another update changes the schedule or makes the requested capacity too low before the edit is saved, the API returns `409 Conflict`; reload and try again.

## View public event details in Postman

1. Send `GET http://127.0.0.1:3000/api/events` and copy the `_id` of a published event.
2. Send `GET http://127.0.0.1:3000/api/events/<eventId>` with **No Auth**. Expect `200 OK` and one event object with its schedule, venue, capacity, registration deadline, and `organizerName`. The name is `null` if the event has no Organizer account.
3. Use the ID of a hidden event or an unknown ID. Both return `404 Not Found`.

## Register and cancel in Postman

Sign in as an **Attendee** and use the Bearer token. Use the ID of a published event whose registration deadline is in the future. These requests require no body.

| Request | Expected result |
| --- | --- |
| `POST /api/events/:eventId/registrations` | `201 Created`, with the registration ID and `CONFIRMED` status |
| Repeat the same POST | `409 Conflict`; the seat count stays unchanged |
| `DELETE /api/events/:eventId/registration` before the event starts | `200 OK` with `CANCELLED` status; a seat becomes available |
| Repeat the POST after cancelling, while booking is still open | `201 Created` with the same registration ID |
| Try to register for a full event or after the deadline | `409 Conflict` |

Use `GET /api/events/:eventId` to check `reservedCount` after each change. An Organizer token returns `403 Forbidden`.

After registration, the response contains `ticketCode`. Send `GET /api/me/registrations` with the same Attendee token to see their registrations and event summaries. Confirmed registrations show the same code. Cancelling invalidates the code, and registering again issues a new one. Registrations created before ticket issuance show no code; cancel and re-register if registration is still open and a seat is available.

Keep the ticket signing key stable across deploys. Set a separate stable `TICKET_SECRET` before issuing production tickets if JWT keys will rotate; otherwise ticket issuance uses `JWT_SECRET`. Changing the effective ticket key prevents the API from displaying previously issued codes.

Registration writes need MongoDB transactions. Atlas supports them; a standalone local MongoDB server does not. To run the registration integration tests against a local replica set, set `UNIEVENT_TEST_MONGODB_PORT` to its port and run `npm test`. The suite creates and removes a temporary database on that loopback server.

## Event Q&A in Postman

Sign in as an Attendee with a CONFIRMED or CHECKED_IN registration and use their Bearer token.

1. Send `GET /api/events/:eventId/questions`. Expect `200 OK` with the event title, `canAsk`, `questions` and `nextCursor`. Questions show the author name, content, creation time and answer status. Emails and ticket details are not included.
2. Send `POST /api/events/:eventId/questions` with JSON `{"content":"What should we prepare for the workshop?"}`. Expect `201 Created` and an UNANSWERED question. Content must contain 1 to 1,000 characters after trimming.
3. Repeat GET to confirm the question appears. Results are newest first, up to 50 per page. Pass `?before=<nextCursor>` to load older questions when the cursor is not null.
4. No token returns `401`. An unregistered or cancelled Attendee returns `403` for both reading and posting. The owning Organizer can read questions but cannot post; other Organizers cannot access them.

On the website, Attendees open **Event Q&A** from **My Tickets**. Organizers open **Q&A** from **My Events**. Hidden events remain accessible to their registered attendees.

## Vote on questions in Postman

1. Use a CONFIRMED or CHECKED_IN Attendee's Bearer token. Copy a question's `_id` from `GET /api/events/:eventId/questions`.
2. Send `POST /api/questions/:questionId/votes` with no body. Expect `201 Created` and `{"questionId":"...","voteCount":1,"hasVoted":true}`.
3. Repeat the same request with the same account. Expect `409 Conflict`; the vote count must not increase. A unique MongoDB index also rejects concurrent duplicates.
4. Use another registered Attendee to vote for the same question. Expect the count to increase by one. Guests receive `401`. Organizers, unregistered Attendees and cancelled Attendees receive `403`.
5. Send `GET /api/events/:eventId/questions?sort=votes`. Questions are sorted by vote count descending; ties use the newest ID first. Use `sort=newest` for chronological ordering.

Both lists include `voteCount` and the current account's `hasVoted`, without disclosing voter identities. Each sort order has its own `nextCursor`; when loading another page, preserve the sort and URL-encode the cursor in `before`. Vote rankings may change between requests as other attendees vote. Refresh the list to see its latest order.

Votes already recorded remain counted if an Attendee later cancels. Cancellation prevents new votes; re-registering does not allow another vote for a previously chosen question. The website changes **Vote** to **Voted**, disables repeat voting and refreshes the first page after a vote.

## Mark answers in Postman

1. Sign in as the Organizer who owns the event. Copy a question's `_id` from the event's Q&A list.
2. Send `PATCH /api/questions/:questionId/status` with the Organizer Bearer token and JSON `{"status":"ANSWERED"}`. Expect `200 OK` with the question's `_id` and `status`.
3. Repeat the request: it still returns `200`. Send `{"status":"UNANSWERED"}` to correct an accidental mark.
4. A guest receives `401`; an Attendee receives `403`; another Organizer receives `404`. Invalid statuses receive `400`. The endpoint only changes status and ignores other supplied fields.

This records that the Organizer answered the question during the event; it does not store a written answer.

The website re-fetches Q&A when it receives a Socket.IO update. If the live connection is unavailable, it checks periodically while the tab is visible and checks again when returning to it. It refreshes the loaded question pages without clearing draft text. Updates pause during submission, voting, status changes or loading more questions, and in hidden tabs. Temporary network errors keep the current list visible and show a retry notice; revoked access and expired sessions are handled separately. Leaving the page removes the timer and cancels pending list requests.

To demo, open an Attendee session and the owning Organizer in separate windows. Keep the Attendee Q&A tab visible, mark a question as answered in the Organizer window and verify the Attendee status changes within the next refresh without reloading the page.
