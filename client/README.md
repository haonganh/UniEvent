# UniEvent client

React + Vite frontend for the UniEvent course project. Interface text is in English.

## Run locally

Start the Express API in a separate terminal from the server directory with npm run dev. From this client directory:

    npm install
    npm run dev

Vite forwards /api requests to http://localhost:3000 using vite.config.js.

## Pages

- /#/events: published events and title search.
- /#/events/:eventId: public event details, local schedule, venue or joining information, and registration deadline.
- /#/sign-in: email/password sign-in.
- /#/create-account: student registration with password confirmation.
- /#/my-tickets: Attendee registration history, ticket codes and cancellation.
- /#/organizer/events: Organizer event list, create and edit forms, and visibility controls.

Sign in with an Organizer account and select **My Events**. Creating an event publishes it immediately. Use **Edit** to update its details or **Hide** to remove it from the public list. Hidden events remain in **My Events** and can be published again. The form uses the device time zone and sends dates to the API in UTC.

The URL hash keeps navigation and browser back/forward working without adding a routing dependency or requiring server fallback rules.

## Authentication

Registration calls POST /api/auth/register and redirects to sign-in with the email prefilled. Passwords are cleared on navigation. Sign-in calls POST /api/auth/login. The access token is kept in sessionStorage for this tab, or in memory if storage is unavailable. It is never shown in the interface or logged.

On reload, GET /api/auth/me verifies the stored token using the Authorization Bearer header. A 401 response clears the session. Network and server errors offer a retry without deleting the token. Sign out removes the tab's token and account state. The current backend has no token revocation endpoint; an issued JWT retains its original expiry.

JWTs stored in browser storage are accessible to same-origin JavaScript. This is a course MVP choice; an HTTP-only cookie design would require coordinated backend changes.

## Design

- White #ffffff, navy #17324d, cobalt #2557d6, pale blue #eaf1fb, yellow #f6cf72.
- Trebuchet MS headings with Segoe UI body text; system fallbacks keep development offline.
- Desktop layout pairs a campus event pass with a focused form. Navigation, form labels, field errors, loading feedback and keyboard focus are shared across both pages.
- Existing event titles/descriptions come directly from MongoDB and may still contain the earlier Vietnamese sample data.

## Verify

    npm run lint
    npm run build

With the backend running, test registration, duplicate email, password mismatch, correct/incorrect sign-in, page reload and sign out. Use Postman to verify /api/auth/me returns 401 without a token or with an invalid token, and 200 with a valid login token.
