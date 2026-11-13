import { useEffect, useRef, useState } from 'react'
import { apiRequest } from '../lib/api'

export default function AuthPage({
  mode,
  auth,
  initialEmail,
  onRegistered,
  onSignedIn,
  onSignOut,
}) {
  const registering = mode === 'register'
  const [values, setValues] = useState({
    name: '',
    email: initialEmail || '',
    password: '',
    confirmPassword: '',
  })
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const errorRef = useRef(null)
  const formRef = useRef(null)
  useEffect(() => {
    if (serverError) errorRef.current?.focus()
  }, [serverError])

  function change(event) {
    const { name, value } = event.target
    setValues((previous) => ({ ...previous, [name]: value }))
    setErrors((previous) => ({ ...previous, [name]: '' }))
    setServerError('')
  }
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const nextErrors = {}
    if (registering && !values.name.trim())
      nextErrors.name = 'Enter your full name.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))
      nextErrors.email = 'Enter a valid email address.'
    if (!values.password) nextErrors.password = 'Enter your password.'
    else if (registering && values.password.length < 8)
      nextErrors.password = 'Use at least 8 characters.'
    if (registering && values.confirmPassword !== values.password)
      nextErrors.confirmPassword = 'Passwords do not match.'
    setErrors(nextErrors)
    setServerError('')
    if (Object.keys(nextErrors).length) {
      formRef.current.elements.namedItem(Object.keys(nextErrors)[0])?.focus()
      return
    }
    setBusy(true)
    const email = values.email.trim().toLowerCase()
    try {
      if (registering) {
        await apiRequest('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            name: values.name.trim(),
            email,
            password: values.password,
          }),
        })
        onRegistered(email)
      } else onSignedIn(await auth.signIn({ email, password: values.password }))
    } catch (err) {
      setServerError(err.message)
    } finally {
      setBusy(false)
    }
  }
  function field(name, label, { type = 'text', autoComplete, hint } = {}) {
    return (
      <div className="field">
        <label htmlFor={name}>{label}</label>
        <div className={name === 'password' ? 'password-input' : undefined}>
          <input
            id={name}
            name={name}
            type={name === 'password' && showPassword ? 'text' : type}
            value={values[name]}
            onChange={change}
            autoComplete={autoComplete}
            required
            disabled={busy}
            spellCheck={name === 'email' ? false : undefined}
            aria-invalid={Boolean(errors[name])}
            aria-describedby={
              errors[name] ? `${name}-error` : hint ? `${name}-hint` : undefined
            }
          />
          {name === 'password' && (
            <button
              type="button"
              className="password-toggle"
              disabled={busy}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          )}
        </div>
        {errors[name] ? (
          <p className="field-error" id={`${name}-error`}>
            {errors[name]}
          </p>
        ) : hint ? (
          <p className="field-hint" id={`${name}-hint`}>
            {hint}
          </p>
        ) : null}
      </div>
    )
  }
  return (
    <div className="auth-layout">
      <aside className="auth-story">
        <div className="story-heading">
          <span className="campus-tag">
            <span aria-hidden="true" /> Your campus, connected
          </span>
          <h1>
            Good things start
            <br />
            with showing up.
          </h1>
          <p>
            A workshop. A new skill. A conversation that stays with you. Find
            your place at UniEvent.
          </p>
        </div>
        <div className="campus-pass" aria-hidden="true">
          <div className="pass-top">
            <span>UniEvent</span>
            <span className="pass-spark">✳</span>
          </div>
          <div className="pass-body">
            <span className="pass-caption">Your next experience</span>
            <strong>
              Learn something.
              <br />
              Meet someone.
            </strong>
          </div>
          <div className="pass-bottom">
            <span>Workshops & campus events</span>
            <span className="pass-stamp">You belong here</span>
          </div>
        </div>
        <p className="story-note">Built around student life.</p>
      </aside>
      <section className="auth-form-panel" aria-labelledby="auth-title">
        <a className="back-link" href="#/events">
          <span aria-hidden="true">‹</span> Back to events
        </a>
        {auth.checking ? (
          <div className="auth-placeholder" role="status">
            Checking your session…
          </div>
        ) : auth.user ? (
          <div className="auth-form-content">
            <span className="welcome-symbol" aria-hidden="true">
              ✓
            </span>
            <h2 id="auth-title">You’re signed in.</h2>
            <p className="auth-intro">Continue as {auth.user.name}.</p>
            <a className="button button-primary button-full" href="#/events">
              Explore events
            </a>
            <button
              className="button button-secondary button-full"
              onClick={onSignOut}
            >
              Sign out
            </button>
          </div>
        ) : auth.hasToken && auth.error ? (
          <div className="auth-form-content">
            <h2 id="auth-title">Let’s reconnect.</h2>
            <p className="auth-intro">
              We couldn’t verify your existing session.
            </p>
            <button
              className="button button-primary button-full"
              onClick={auth.retrySession}
            >
              Try again
            </button>
            <button
              className="button button-secondary button-full"
              onClick={onSignOut}
            >
              Sign out
            </button>
          </div>
        ) : (
          <div className="auth-form-content">
            <h2 id="auth-title">
              {registering ? 'Create your account.' : 'Welcome back.'}
            </h2>
            <p className="auth-intro">
              {registering
                ? 'A little about you. A lot to discover.'
                : 'Sign in to your UniEvent account.'}
            </p>
            {serverError && (
              <div
                className="form-error"
                role="alert"
                tabIndex={-1}
                ref={errorRef}
              >
                {serverError}
              </div>
            )}
            <form onSubmit={submit} noValidate ref={formRef} aria-busy={busy}>
              {registering &&
                field('name', 'Full name', { autoComplete: 'name' })}
              {field('email', 'Email address', {
                type: 'email',
                autoComplete: 'email',
              })}
              {field('password', 'Password', {
                type: 'password',
                autoComplete: registering ? 'new-password' : 'current-password',
                hint: registering ? 'Use at least 8 characters.' : undefined,
              })}
              {registering &&
                field('confirmPassword', 'Confirm password', {
                  type: 'password',
                  autoComplete: 'new-password',
                })}
              <button
                className="button button-primary button-full submit-button"
                type="submit"
                disabled={busy}
              >
                {busy
                  ? registering
                    ? 'Creating account…'
                    : 'Signing in…'
                  : registering
                    ? 'Create account'
                    : 'Sign in'}
              </button>
              <span className="sr-only" role="status">
                {busy ? 'Please wait while we process your request.' : ''}
              </span>
            </form>
            <p className="auth-switch">
              {registering ? 'Already have an account? ' : 'New to UniEvent? '}
              <a href={registering ? '#/sign-in' : '#/create-account'}>
                {registering ? 'Sign in' : 'Create an account'}
              </a>
            </p>
          </div>
        )}
        <p className="auth-footnote">
          More learning. More people. More campus.
        </p>
      </section>
    </div>
  )
}
