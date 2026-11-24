import { useEffect, useRef, useState } from 'react'
import Brand from './components/Brand'
import { useAuth } from './hooks/useAuth'
import AuthPage from './pages/AuthPage'
import EventsPage from './pages/EventsPage'
import EventDetailsPage from './pages/EventDetailsPage'
import MyTicketsPage from './pages/MyTicketsPage'
import OrganizerEventsPage from './pages/OrganizerEventsPage'
import QuestionsPage from './pages/QuestionsPage'
import './App.css'

const currentPage = () => window.location.hash.slice(1) || '/events'
const pageTitles = {
  '/sign-in': 'Sign in',
  '/create-account': 'Create account',
  '/events': 'Campus events',
  '/organizer/events': 'My Events',
  '/organizer/events/new': 'Create event',
  '/my-tickets': 'My Tickets',
}

function App() {
  const [page, setPage] = useState(currentPage)
  const [eventSearch, setEventSearch] = useState('')
  const [afterSignIn, setAfterSignIn] = useState('')
  const [notice, setNotice] = useState('')
  const [registeredEmail, setRegisteredEmail] = useState('')
  const mainRef = useRef(null)
  const auth = useAuth()
  const eventId = /^\/events\/([^/]+)$/.exec(page)?.[1]
  const questionsEventId = /^\/events\/([^/]+)\/questions$/.exec(page)?.[1]
  const managedEvent =
    /^\/organizer\/events\/([^/]+)(?:\/(overview|registrations|check-in|questions|feedback|edit))?$/.exec(
      page,
    )
  const creatingEvent = page === '/organizer/events/new'
  const organizerPage = page === '/organizer/events' || Boolean(managedEvent)

  useEffect(() => {
    const updatePage = () => setPage(currentPage())
    window.addEventListener('hashchange', updatePage)
    return () => window.removeEventListener('hashchange', updatePage)
  }, [])

  useEffect(() => {
    const title =
      pageTitles[page] ??
      (questionsEventId
        ? 'Event Q&A'
        : organizerPage
          ? 'Manage event'
          : eventId
            ? 'Event details'
            : 'Page not found')
    document.title = title + ' | UniEvent'
    mainRef.current?.focus()
    window.scrollTo(0, 0)
  }, [eventId, questionsEventId, organizerPage, page])

  function signOut() {
    auth.signOut()
    setNotice('You have signed out.')
    window.location.hash = '/sign-in'
  }

  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()
          mainRef.current?.focus()
        }}
      >
        Skip to content
      </a>
      <header className="site-header">
        <div className="header-inner">
          <Brand />
          <nav className="primary-nav" aria-label="Main navigation">
            <a
              className="nav-events"
              href="#/events"
              aria-current={page === '/events' ? 'page' : undefined}
            >
              Events
            </a>
            {auth.checking ? (
              <span className="session-check" role="status">
                Checking session...
              </span>
            ) : auth.user ? (
              <>
                {auth.user.role === 'ORGANIZER' && (
                  <a
                    href="#/organizer/events"
                    aria-current={organizerPage ? 'page' : undefined}
                  >
                    My Events
                  </a>
                )}
                {auth.user.role === 'ATTENDEE' && (
                  <a
                    href="#/my-tickets"
                    aria-current={page === '/my-tickets' ? 'page' : undefined}
                  >
                    My Tickets
                  </a>
                )}
                <span className="account-name">
                  <span className="account-avatar" aria-hidden="true">
                    {auth.user.name.charAt(0).toUpperCase()}
                  </span>
                  {auth.user.name}
                </span>
                <button
                  className="button button-secondary button-small"
                  onClick={signOut}
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <a
                  className="nav-sign-in"
                  href="#/sign-in"
                  aria-current={page === '/sign-in' ? 'page' : undefined}
                >
                  Sign in
                </a>
                <a
                  className="button button-primary button-small"
                  href="#/create-account"
                >
                  Create account
                </a>
              </>
            )}
          </nav>
        </div>
      </header>
      {notice && (
        <div className="notice-bar">
          <p role="status">{notice}</p>
          <button
            aria-label="Dismiss notification"
            onClick={() => setNotice('')}
          >
            ×
          </button>
        </div>
      )}
      {auth.error && (
        <div className="notice-bar notice-warning">
          <p role="alert">{auth.error}</p>
          {auth.hasToken && (
            <button
              className="text-button"
              onClick={auth.retrySession}
              disabled={auth.checking}
            >
              {auth.checking ? 'Checking...' : 'Try again'}
            </button>
          )}
        </div>
      )}
      <main id="main-content" tabIndex={-1} ref={mainRef}>
        {page === '/events' ? (
          <EventsPage search={eventSearch} setSearch={setEventSearch} />
        ) : questionsEventId ? (
          auth.checking ? (
            <p className="empty-state" role="status">
              Checking session...
            </p>
          ) : auth.user ? (
            <QuestionsPage
              key={questionsEventId + auth.user.id}
              eventId={questionsEventId}
              accessToken={auth.accessToken}
              request={auth.request}
              onSessionExpired={auth.expireSession}
              organizer={auth.user.role === 'ORGANIZER'}
            />
          ) : (
            <section className="empty-state">
              <h1>Sign in to join event Q&amp;A</h1>
              <a
                href="#/sign-in"
                className="button button-primary"
                onClick={() => setAfterSignIn(page)}
              >
                Sign in
              </a>
            </section>
          )
        ) : eventId ? (
          <EventDetailsPage
            key={eventId}
            eventId={eventId}
            auth={auth}
            onSignIn={() => setAfterSignIn(page)}
          />
        ) : page === '/my-tickets' ? (
          auth.checking ? (
            <p className="empty-state" role="status">
              Checking session...
            </p>
          ) : auth.user?.role === 'ATTENDEE' ? (
            <MyTicketsPage
              key={auth.user.id}
              request={auth.request}
              onSessionExpired={auth.expireSession}
            />
          ) : (
            <section className="empty-state">
              <h1>
                {auth.user
                  ? 'Attendee access required'
                  : 'Sign in to see your tickets'}
              </h1>
              {auth.user ? (
                <a href="#/events" className="button button-primary">
                  Explore events
                </a>
              ) : (
                <a
                  href="#/sign-in"
                  className="button button-primary"
                  onClick={() => setAfterSignIn('/my-tickets')}
                >
                  Sign in
                </a>
              )}
            </section>
          )
        ) : organizerPage ? (
          auth.checking ? (
            <p className="empty-state" role="status">
              Checking session...
            </p>
          ) : auth.user?.role === 'ORGANIZER' ? (
            <OrganizerEventsPage
              accessToken={auth.accessToken}
              eventId={creatingEvent ? undefined : managedEvent?.[1]}
              view={creatingEvent ? 'create' : managedEvent?.[2]}
              request={auth.request}
              onSessionExpired={auth.expireSession}
              onSignOut={signOut}
            />
          ) : auth.user ? (
            <section className="empty-state">
              <h1>Organizer access required</h1>
              <p>Sign in as an Organizer to manage events.</p>
              <a className="button button-primary" href="#/events">
                Explore events
              </a>
            </section>
          ) : (
            <section className="empty-state">
              <h1>Sign in to manage events</h1>
              <a
                className="button button-primary"
                href="#/sign-in"
                onClick={() => setAfterSignIn(page)}
              >
                Sign in
              </a>
            </section>
          )
        ) : ['/sign-in', '/create-account'].includes(page) ? (
          <AuthPage
            key={page}
            mode={page === '/create-account' ? 'register' : 'login'}
            auth={auth}
            initialEmail={registeredEmail}
            onSignOut={signOut}
            onRegistered={(email) => {
              setRegisteredEmail(email)
              setNotice('Your account is ready. Sign in to continue.')
              window.location.hash = '/sign-in'
            }}
            onSignedIn={(user) => {
              setNotice('Welcome back, ' + user.name + '.')
              window.location.hash = afterSignIn || '/events'
              setAfterSignIn('')
            }}
          />
        ) : (
          <section className="empty-state">
            <h1>Page not found.</h1>
            <p>Let's get you back to campus events.</p>
            <a className="button button-primary" href="#/events">
              Explore events
            </a>
          </section>
        )}
      </main>
      <footer className="site-footer">
        <span>UniEvent</span>
        <p>A place for campus experiences.</p>
      </footer>
    </div>
  )
}

export default App
