import { useEffect, useRef, useState } from 'react'
import './QuestionsPage.css'

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

export default function QuestionsPage({
  eventId,
  request,
  onSessionExpired,
  organizer,
  embedded = false,
}) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [content, setContent] = useState('')
  const [sending, setSending] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [sort, setSort] = useState('newest')
  const [votingId, setVotingId] = useState(null)
  const [statusId, setStatusId] = useState(null)
  const [syncError, setSyncError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState('')
  const input = useRef(null)
  const loadedPages = useRef(1)
  const revision = useRef(0)
  const busyRef = useRef(false)
  const path = '/events/' + eventId + '/questions'
  const listPath = path + '?sort=' + sort
  const busy = sending || loadingMore || Boolean(votingId) || Boolean(statusId)

  useEffect(() => {
    busyRef.current = busy
  }, [busy])

  useEffect(() => {
    const feed = { active: true, fetching: false, hasLoaded: false }
    const controller = new AbortController()

    async function load(background = false) {
      if (
        feed.fetching ||
        (background && (!feed.hasLoaded || busyRef.current || document.hidden))
      )
        return
      feed.fetching = true
      const version = revision.current
      try {
        let result = await request(listPath, { signal: controller.signal })
        for (
          let page = 1;
          page < loadedPages.current && result.nextCursor;
          page++
        ) {
          const next = await request(
            listPath + '&before=' + encodeURIComponent(result.nextCursor),
            { signal: controller.signal },
          )
          const seen = new Set(result.questions.map((question) => question._id))
          result = {
            ...result,
            questions: [
              ...result.questions,
              ...next.questions.filter((question) => !seen.has(question._id)),
            ],
            nextCursor: next.nextCursor,
          }
        }
        if (feed.active && revision.current === version) {
          feed.hasLoaded = true
          setData(result)
          setSyncError('')
        }
      } catch (failure) {
        if (!feed.active || revision.current !== version) return
        if (failure.status === 401) onSessionExpired()
        else if (!background || [403, 404].includes(failure.status)) {
          feed.hasLoaded = false
          setError(failure.message)
        } else {
          setSyncError(
            'Live updates could not be loaded. Retrying automatically.',
          )
        }
      } finally {
        feed.fetching = false
      }
    }

    load()
    const timer = window.setInterval(() => load(true), 10000)
    const onVisible = () => {
      if (!document.hidden) load(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      feed.active = false
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [request, listPath, attempt, onSessionExpired])

  function refreshList() {
    revision.current++
    loadedPages.current = 1
    setData(null)
    setError('')
    setSyncError('')
    setAttempt((value) => value + 1)
  }

  async function send(event) {
    event.preventDefault()
    if (busy || !content.trim()) return
    revision.current++
    setSending(true)
    setActionError('')
    setNotice('')
    try {
      await request(path, {
        method: 'POST',
        body: JSON.stringify({ content }),
      })
      setContent('')
      setNotice('Question submitted.')
      refreshList()
    } catch (failure) {
      if (failure.status === 401) onSessionExpired()
      else setActionError(failure.message)
    } finally {
      setSending(false)
    }
  }

  async function loadMore() {
    if (busy || !data.nextCursor) return
    revision.current++
    setLoadingMore(true)
    setActionError('')
    try {
      const next = await request(
        listPath + '&before=' + encodeURIComponent(data.nextCursor),
      )
      loadedPages.current++
      setData((current) => {
        const known = new Set(current.questions.map((question) => question._id))
        return {
          ...current,
          questions: [
            ...current.questions,
            ...next.questions.filter((question) => !known.has(question._id)),
          ],
          nextCursor: next.nextCursor,
        }
      })
    } catch (failure) {
      if (failure.status === 401) onSessionExpired()
      else setActionError(failure.message)
    } finally {
      setLoadingMore(false)
    }
  }

  async function vote(question) {
    if (busy || question.hasVoted) return
    revision.current++
    setVotingId(question._id)
    setActionError('')
    setNotice('')
    try {
      await request('/questions/' + question._id + '/votes', { method: 'POST' })
      setNotice('Vote recorded.')
      refreshList()
    } catch (failure) {
      if (failure.status === 401) onSessionExpired()
      else {
        setActionError(failure.message)
        if (failure.status === 409) refreshList()
      }
    } finally {
      setVotingId(null)
    }
  }

  async function changeStatus(question) {
    if (busy) return
    revision.current++
    setStatusId(question._id)
    setActionError('')
    setNotice('')
    const status = question.status === 'ANSWERED' ? 'UNANSWERED' : 'ANSWERED'
    try {
      const updated = await request('/questions/' + question._id + '/status', {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setData((current) => ({
        ...current,
        questions: current.questions.map((entry) =>
          entry._id === updated._id
            ? { ...entry, status: updated.status }
            : entry,
        ),
      }))
      setNotice(
        status === 'ANSWERED'
          ? 'Question marked as answered.'
          : 'Question marked as unanswered.',
      )
    } catch (failure) {
      if (failure.status === 401) onSessionExpired()
      else setActionError(failure.message)
    } finally {
      setStatusId(null)
    }
  }

  return (
    <section
      className={
        'questions-page' + (embedded ? ' questions-page-embedded' : '')
      }
      aria-labelledby={embedded ? undefined : 'questions-heading'}
      aria-label={embedded ? 'Event Q&A' : undefined}
    >
      {!embedded && (
        <>
          <a
            className="questions-back"
            href={organizer ? '#/organizer/events' : '#/my-tickets'}
          >
            {organizer ? 'Back to My Events' : 'Back to My Tickets'}
          </a>
          <h1 id="questions-heading">Event Q&amp;A</h1>
        </>
      )}
      {error ? (
        <div className="questions-feedback">
          <p role="alert">{error}</p>
          <button
            className="button button-secondary"
            onClick={() => {
              refreshList()
            }}
          >
            Try again
          </button>
        </div>
      ) : !data ? (
        <p role="status">Loading questions…</p>
      ) : (
        <>
          {!embedded && (
            <h2 className="questions-event-title">{data.event.title}</h2>
          )}
          {data.canAsk ? (
            <form className="questions-composer" onSubmit={send}>
              <label htmlFor="question-content">Your question</label>
              <textarea
                id="question-content"
                ref={input}
                value={content}
                onChange={(event) => setContent(event.target.value)}
                placeholder="What would you like to ask?"
                maxLength={1000}
                required
                readOnly={sending}
                aria-describedby="question-limit"
                rows={3}
              />
              <div className="questions-compose-actions">
                <span id="question-limit">
                  {content.length}/1,000 characters
                </span>
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={busy || !content.trim()}
                >
                  {sending ? 'Sending…' : 'Send question'}
                </button>
              </div>
            </form>
          ) : (
            <p className="questions-caption">
              Questions from your registered attendees.
            </p>
          )}
          {notice && (
            <p className="questions-success" role="status">
              {notice}
            </p>
          )}
          {actionError && (
            <p className="form-error" role="alert">
              {actionError}
            </p>
          )}
          <p className="questions-live-note">
            Updates every 10 seconds while this tab is visible.
          </p>
          {syncError && (
            <p className="questions-sync-warning" role="status">
              {syncError}
            </p>
          )}
          <div className="questions-list-heading">
            <h2>Questions</h2>
            <label className="questions-sort">
              Sort by
              <select
                value={sort}
                disabled={busy}
                onChange={(event) => {
                  setSort(event.target.value)
                  refreshList()
                  setActionError('')
                }}
              >
                <option value="newest">Newest first</option>
                <option value="votes">Most votes</option>
              </select>
            </label>
          </div>
          {data.questions.length ? (
            <ul className="questions-list">
              {data.questions.map((question) => (
                <li key={question._id}>
                  <article>
                    <h3>{question.content}</h3>
                    <div className="question-meta">
                      {data.canAsk ? (
                        <button
                          type="button"
                          className={
                            'question-vote' +
                            (question.hasVoted ? ' is-voted' : '')
                          }
                          disabled={busy || question.hasVoted}
                          aria-pressed={question.hasVoted}
                          aria-label={
                            (question.hasVoted ? 'Voted for: ' : 'Vote for: ') +
                            question.content
                          }
                          onClick={() => vote(question)}
                        >
                          <span aria-hidden="true">↑</span>
                          {votingId === question._id
                            ? 'Voting…'
                            : question.hasVoted
                              ? 'Voted'
                              : 'Vote'}
                          <strong>{question.voteCount ?? 0}</strong>
                        </button>
                      ) : (
                        <span>{question.voteCount ?? 0} votes</span>
                      )}
                      <span>{question.authorName}</span>
                      <time dateTime={question.createdAt}>
                        {dateFormat.format(new Date(question.createdAt))}
                      </time>
                      <span
                        className={
                          'question-status' +
                          (question.status === 'ANSWERED' ? ' is-answered' : '')
                        }
                      >
                        {question.status === 'ANSWERED'
                          ? 'Answered'
                          : 'Unanswered'}
                      </span>
                      {organizer && !data.canAsk && (
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          disabled={busy}
                          aria-label={
                            (question.status === 'ANSWERED'
                              ? 'Mark as unanswered: '
                              : 'Mark as answered: ') + question.content
                          }
                          onClick={() => changeStatus(question)}
                        >
                          {statusId === question._id
                            ? 'Saving…'
                            : question.status === 'ANSWERED'
                              ? 'Mark as unanswered'
                              : 'Mark as answered'}
                        </button>
                      )}
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          ) : (
            <p className="questions-feedback">
              {data.canAsk
                ? 'No questions yet. Start the conversation.'
                : 'No questions from attendees yet.'}
            </p>
          )}
          {data.nextCursor && (
            <button
              type="button"
              className="button button-secondary"
              onClick={loadMore}
              disabled={busy}
            >
              {loadingMore ? 'Loading…' : 'Load more questions'}
            </button>
          )}
        </>
      )}
    </section>
  )
}
