import { useCallback, useEffect, useState } from 'react'
import { apiRequest } from '../lib/api'

const storageKey = 'unievent.accessToken'
function readToken() {
  try {
    return sessionStorage.getItem(storageKey) || ''
  } catch {
    return ''
  }
}
function saveToken(token) {
  try {
    if (token) sessionStorage.setItem(storageKey, token)
    else sessionStorage.removeItem(storageKey)
  } catch {
    /* Sign-in still works in memory if browser storage is unavailable. */
  }
}

export function useAuth() {
  const [token, setToken] = useState(readToken)
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(Boolean(token))
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  const expireSession = useCallback(() => {
    saveToken('')
    setToken('')
    setUser(null)
    setChecking(false)
    setError('Your session has expired. Please sign in again.')
  }, [])

  const request = useCallback(
    (path, options = {}) =>
      apiRequest(path, {
        ...options,
        headers: { ...options.headers, Authorization: 'Bearer ' + token },
      }),
    [token],
  )

  useEffect(() => {
    if (!token) return
    let active = true
    apiRequest('/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then((data) => {
        if (active) {
          setUser(data.user)
          setError('')
        }
      })
      .catch((err) => {
        if (!active) return
        if (err.status === 401) {
          expireSession()
        } else setError('Unable to verify your session. Try again or sign out.')
      })
      .finally(() => {
        if (active) setChecking(false)
      })
    return () => {
      active = false
    }
  }, [token, retry, expireSession])

  async function signIn(credentials) {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    })
    if (!data.accessToken || !data.user)
      throw new Error('Unable to sign in. Please try again.')
    saveToken(data.accessToken)
    setToken(data.accessToken)
    setUser(data.user)
    setChecking(false)
    setError('')
    return data.user
  }
  function signOut() {
    saveToken('')
    setToken('')
    setUser(null)
    setChecking(false)
    setError('')
  }
  function retrySession() {
    setChecking(true)
    setError('')
    setRetry((value) => value + 1)
  }
  return {
    user,
    checking,
    error,
    hasToken: Boolean(token),
    accessToken: token,
    signIn,
    signOut,
    retrySession,
    request,
    expireSession,
  }
}
