import { useEffect, useRef, useState } from 'react'
import Brand from './components/Brand'
import { useAuth } from './hooks/useAuth'
import AuthPage from './pages/AuthPage'
import EventsPage from './pages/EventsPage'
import './App.css'

const currentPage = () => window.location.hash.slice(1) || '/events'

function App() {
  const [page, setPage] = useState(currentPage)
  const [notice, setNotice] = useState('')
  const [registeredEmail, setRegisteredEmail] = useState('')
  const mainRef = useRef(null)
  const auth = useAuth()

  useEffect(() => {
    const updatePage = () => setPage(currentPage())
    window.addEventListener('hashchange', updatePage)
    return () => window.removeEventListener('hashchange', updatePage)
  }, [])

  useEffect(() => {
    const title =
      page === '/sign-in'
        ? 'Sign in'
        : page === '/create-account'
          ? 'Create account'
          : page === '/events'
            ? 'Campus events'
            : 'Page not found'
    document.title = title + ' | UniEvent'
    mainRef.current?.focus()
    window.scrollTo(0, 0)
  }, [page])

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
          <EventsPage />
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
              window.location.hash = '/events'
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
