# UniEvent API

Run `npm run dev` in this directory. Run `npm test` to check authorization and event creation; the tests replace database calls and do not connect to Atlas.

## Organizer access in Postman

1. Call `POST /api/auth/login` using a demo account. Copy the returned `accessToken` into Postman without copying it into a shared request or screenshot.
2. Call `GET http://127.0.0.1:3000/api/organizer/access`. Select **Bearer Token** for the authenticated cases.

| Authorization | Expected result |
| --- | --- |
| No Auth, invalid token, or expired token | 401 Unauthorized |
| Valid token for an Attendee | 403 Forbidden |
| Valid token for an Organizer | 200 OK, `{"access":"granted"}` |

Sign-up always creates an Attendee. To prepare a dedicated Organizer demo account, register it normally, then use the Atlas Data Explorer for the development database `unievent` to find that exact account by email in `users`. Edit only its `role` to `ORGANIZER` and sign in again. Keep a separate Attendee account to test the 403 case.

Protected routes run `requireAuth` before `requireRole('ORGANIZER')`. The role guard reads the current role from MongoDB; an earlier JWT does not preserve Organizer access after the role is removed. Organizer event routes will also need to check ownership of each event separately.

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
