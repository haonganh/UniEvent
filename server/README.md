# UniEvent API

Run `npm run dev` in this directory. Run `npm test` to check authorization with test accounts in memory; the tests do not connect to Atlas.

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
