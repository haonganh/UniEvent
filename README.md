# UniEvent

UniEvent is a campus event management application for discovering workshops, reserving seats, checking in with QR tickets, and running live Q&A.

## Live deployment

- [Website](https://univerevent-f4f5f5csg0buecdg.eastasia-01.azurewebsites.net/)
- API base URL: `https://univerevent-f4f5f5csg0buecdg.eastasia-01.azurewebsites.net/api`
- [API health check](https://univerevent-f4f5f5csg0buecdg.eastasia-01.azurewebsites.net/api/health)
- [Swagger UI](https://univerevent-f4f5f5csg0buecdg.eastasia-01.azurewebsites.net/api/docs/)

## Features

| Role | Capabilities |
| --- | --- |
| Guest | Browse, search, and filter published events. |
| Attendee | Reserve or cancel a seat, view QR tickets, download a calendar file, ask and vote on questions, and leave feedback after checking in and completing the event. |
| Organizer | Create, edit, hide, republish, or cancel owned events. Manage registrations, export CSV, check in attendees by QR or ticket code, moderate Q&A, and review attendance and feedback. |

## Architecture

- **Frontend** uses React and Vite. See the [client guide](client/README.md).
- **Backend** uses Node.js and Express, with JWT authentication and role checks. See the [server guide](server/README.md).
- **Database** uses MongoDB Atlas. Registration and event cancellation use MongoDB transactions.
- **Live Q&A** uses Socket.IO. Azure App Service serves the frontend, API, and Swagger on the same host.

## Run locally

Use Node.js 24 LTS, npm, and MongoDB Atlas or a local MongoDB replica set.

1. In `server/`, run `npm ci`.
2. Use `server/.env.example` as a template for `server/.env` and set `MONGODB_URI` and `JWT_SECRET`. `TICKET_SECRET` is optional and defaults to `JWT_SECRET`. Keep real values outside version control.
3. In `server/`, run `npm run dev`. To add sample events to your development database, run `npm run seed` first.
4. In a second terminal, run `npm ci` and `npm run dev` in `client/`.

Open [the local web app](http://localhost:5173/) or [local Swagger UI](http://localhost:3000/api/docs/).

## Demo workflow

1. Open separate Organizer and Attendee sessions. Public sign-up creates an Attendee account. Follow the [server guide](server/README.md) to prepare an Organizer account.
2. Create a future event as Organizer. Register as Attendee and open **My Tickets** to view the QR ticket.
3. Check in the Attendee, confirm that attendance totals update, and test live Q&A in both sessions.
4. Use an ended event with a checked-in Attendee to demonstrate feedback.

## Testing

- In `client/`, run `npm run lint`, `node --test`, and `npm run build`.
- In `server/`, run `npm test`. Set `UNIEVENT_TEST_MONGODB_PORT` to enable integration tests with a local MongoDB replica set.
- In Swagger, sign in and use **Authorize** to test protected endpoints. You can also import the [OpenAPI specification](server/openapi.json) into Postman.