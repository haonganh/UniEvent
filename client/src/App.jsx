import { useEffect, useState } from 'react'
import './App.css'

function App() {
  const [events, setEvents] = useState([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    async function loadEvents() {
      try {
        const response = await fetch('/api/events')

        if (!response.ok) {
          throw new Error('Không thể tải danh sách sự kiện')
        }

        const data = await response.json()
        setEvents(data)
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    loadEvents()
  }, [])

  const visibleEvents = events.filter((event) =>
    event.title.toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div className="page">
      <header className="site-header">
        <strong>UniEvent</strong>
        <nav>Sự kiện</nav>
      </header>

      <main className="container">
        <h1>Khám phá sự kiện</h1>
        <p>Tìm workshop và sự kiện dành cho sinh viên.</p>

        <input
          className="search-input"
          type="search"
          placeholder="Tìm kiếm sự kiện..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        {loading && <p>Đang tải sự kiện...</p>}
        {error && <p role="alert">{error}</p>}

        {!loading && !error && visibleEvents.length === 0 && (
          <p>Không tìm thấy sự kiện nào.</p>
        )}

        {!loading && !error && visibleEvents.length > 0 && (
          <div className="event-grid">
            {visibleEvents.map((event) => (
              <article className="event-card" key={event._id}>
                <div className="event-image">UniEvent</div>
                <div className="event-content">
                  <h2>{event.title}</h2>
                  <p>{event.description}</p>
                  <p>
                    <strong>Thời gian:</strong>{' '}
                    {new Date(event.startAt).toLocaleString('vi-VN')}
                  </p>
                  <p>
                    <strong>Địa điểm:</strong> {event.location}
                  </p>
                  <p>
                    <strong>Còn lại:</strong>{' '}
                    {event.capacity - event.reservedCount} chỗ
                  </p>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}

export default App