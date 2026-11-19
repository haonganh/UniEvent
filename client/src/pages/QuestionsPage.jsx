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
}) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [content, setContent] = useState('')
  const [sending, setSending] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [sort, setSort] = useState('newest')
  const [votingId, setVotingId] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState('')
  const input = useRef(null)
  const path = '/events/' + eventId + '/questions'
  const listPath = path + '?sort=' + sort
  const busy = sending || loadingMore || Boolean(votingId)

  useEffect(() => {
    let active = true
    request(listPath)
      .then((result) => {
        if (active) setData(result)
      })
      .catch((failure) => {
        if (!active) return
        if (failure.status === 401) onSessionExpired()
        else setError(failure.message)
      })
    return () => {
      active = false
    }
  }, [request, listPath, attempt, onSessionExpired])

  function refreshList() {
    setData(null)
    setError('')
    setAttempt((value) => value + 1)
  }

  async function send(event) {
    event.preventDefault()
    if (busy || !content.trim()) return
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
    setLoadingMore(true)
    setActionError('')
    try {
      const next = await request(
        listPath + '&before=' + encodeURIComponent(data.nextCursor),
      )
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

  return (
    <section className="questions-page" aria-labelledby="questions-heading">
      <a
        className="questions-back"
        href={organizer ? '#/organizer/events' : '#/my-tickets'}
      >
        {organizer ? 'Back to My Events' : 'Back to My Tickets'}
      </a>
      <h1 id="questions-heading">Event Q&amp;A</h1>
      {error ? (
        <div className="questions-feedback">
          <p role="alert">{error}</p>
          <button
            className="button button-secondary"
            onClick={() => {
              setError('')
              setAttempt((n) => n + 1)
            }}
          >
            Try again
          </button>
        </div>
      ) : !data ? (
        <p role="status">Loading questions…</p>
      ) : (
        <>
          <h2 className="questions-event-title">{data.event.title}</h2>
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
          <div className="questions-list-heading">
            <h2>Questions</h2>
            <label className="questions-sort">
              Sort by
              <select
                value={sort}
                disabled={busy}
                onChange={(event) => {
                  setSort(event.target.value)
                  setData(null)
                  setError('')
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
                      <span className="question-status">
                        {question.status === 'ANSWERED'
                          ? 'Answered'
                          : 'Unanswered'}
                      </span>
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
