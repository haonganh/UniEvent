# UniEvent

UniEvent is a campus event and workshop management application. Students can discover events, reserve seats, and show QR tickets at check-in. Organizers can manage events, run live Q&A, track attendance, and collect feedback.

## Features

| Role | What you can do |
| --- | --- |
| Guest | Browse published events, search by title, filter by date, format or availability, and view event details. |
| Attendee | Register for events, cancel eligible reservations, view ticket codes and QR codes in **My Tickets**, and download an `.ics` calendar file. Ask questions and vote in live Q&A. After an event ends, checked-in attendees can submit a rating and an optional comment. |
| Organizer | Create, edit, hide, republish or cancel owned events. Search and filter registrations, export CSV, check in attendees by code or camera, see attendance statistics, mark questions as answered, and review feedback. |

Event cancellation is available before the start time. It invalidates tickets and shows the cancellation and optional reason in **My Tickets**.

## Project structure

- [`client/`](client/) contains the React and Vite web app.
- [`server/`](server/) contains the Node.js and Express REST API, MongoDB models built with Mongoose, and Socket.IO for live Q&A.
- [`server/openapi.json`](server/openapi.json) defines the API in OpenAPI 3.0.3.

## Run locally

Use Node.js **22.12 or newer**, npm, and a MongoDB Atlas cluster or a local MongoDB replica set. Registration and event cancellation use MongoDB transactions.

1. From the repository root, prepare the backend in PowerShell.

   ```powershell
   cd server
   npm ci
   if (-not (Test-Path .env)) { Copy-Item .env.example .env }
   ```

2. Set these variables in `server/.env`. For Atlas, use a database user and allow connections from the machine running the backend.

   | Variable | Purpose |
   | --- | --- |
   | `MONGODB_URI` | MongoDB connection string. The backend uses the `unievent` database. |
   | `JWT_SECRET` | A long random secret used to sign access tokens. |
   | `TICKET_SECRET` | Optional separate signing secret for ticket codes. The backend falls back to `JWT_SECRET`. Keep the effective ticket secret stable to preserve existing codes. |

   Keep your populated `.env` on your machine or in your hosting provider's environment settings.

3. From `server/`, start the API. Optionally run `npm run seed` first to add two sample events. Rerunning the seed command avoids duplicates.

   ```powershell
   npm run dev
   ```

4. Open a second terminal at the repository root and start the frontend.

   ```powershell
   cd client
   npm ci
   npm run dev
   ```

| Service | Default local URL |
| --- | --- |
| Web app | [http://localhost:5173](http://localhost:5173) |
| REST API base | `http://localhost:3000/api` |
| Health check | [GET /api/health](http://localhost:3000/api/health) |
| Swagger UI | [http://localhost:3000/api/docs/](http://localhost:3000/api/docs/) |

## Try the API

In Swagger UI, run **POST /auth/login** using a demo account, then paste its `accessToken` into **Authorize**. The paths displayed in Swagger are relative to `/api`, so `/auth/login` calls `/api/auth/login`.

You can also import [`server/openapi.json`](server/openapi.json) into Postman. See the [server guide](server/README.md) for request examples and the [client guide](client/README.md) for frontend details.

## Demo

1. Create two accounts. Sign-up assigns the `ATTENDEE` role. To prepare a demo Organizer, find that account in `unievent.users`, change its `role` to `ORGANIZER`, then sign in again. Keep the other account as an Attendee.
2. As Organizer, create a future event in **My Events**. As Attendee in a separate browser session, open the event and select **Register for event**. Open **My Tickets** to find the ticket code, QR code, and calendar download.
3. Use both sessions to demonstrate Q&A. The Attendee submits a question or votes, and the Organizer marks a question as answered.
4. As Organizer, open **My Events → Manage → Check in**. Enter the ticket code or choose **Scan QR code**, then select **Check in**. Open **Overview** for attendance and **Registrations** for the roster and CSV export.
5. Use an ended event with a checked-in Attendee to demonstrate **Leave feedback** and the Organizer's **Feedback** tab. Use a separate future event to show cancellation and the message in **My Tickets**.

Camera access requires browser permission and HTTPS or localhost. The ticket code can also be entered manually.

## Verification

- In `client/`, run `npm run lint`, `node --test`, and `npm run build`.
- In `server/`, run `npm test`. MongoDB integration tests run when `UNIEVENT_TEST_MONGODB_PORT` points to a local replica set.

## Deployment

Build the frontend with `npm run build` from `client/` and serve `client/dist` over HTTPS. Start the backend with `npm start` from `server/`, with the MongoDB URI and signing secrets configured on the host. The frontend uses relative URLs, so route `/api` and `/socket.io` from the web app origin to the backend. Enable WebSocket forwarding for `/socket.io`.

Share the web app URL, the API base URL ending in `/api`, and the Swagger URL ending in `/api/docs/` with reviewers.
