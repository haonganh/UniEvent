import { useEffect, useRef, useState } from 'react'
import { ticketCodeFromQr } from '../lib/ticketQr'

export default function TicketQrScanner({ onDetected, onClose }) {
  const video = useRef(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const camera = { active: true, scanner: null, detected: false }
    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError(
          'Camera access requires HTTPS or localhost and a supported browser. You can enter the ticket code instead.',
        )
        return
      }
      try {
        const { default: QrScanner } = await import('qr-scanner')
        if (!camera.active) return
        camera.scanner = new QrScanner(
          video.current,
          (result) => {
            if (!camera.active || camera.detected) return
            const code = ticketCodeFromQr(result.data)
            if (!code) {
              setError(
                'This QR code is not a UniEvent ticket. Show the QR code from My Tickets.',
              )
              return
            }
            camera.detected = true
            camera.scanner.stop()
            onDetected(code)
          },
          {
            returnDetailedScanResult: true,
            preferredCamera: 'environment',
            maxScansPerSecond: 5,
            onDecodeError: () => {},
          },
        )
        await camera.scanner.start()
        if (!camera.active) camera.scanner.destroy()
        else setReady(true)
      } catch {
        camera.scanner?.destroy()
        if (camera.active)
          setError(
            'Unable to open the camera. Allow camera access, check that no other app is using it, or enter the ticket code instead.',
          )
      }
    }
    start()
    const onHidden = () => {
      if (document.hidden) onClose()
    }
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      camera.active = false
      camera.scanner?.destroy()
      document.removeEventListener('visibilitychange', onHidden)
    }
  }, [onDetected, onClose])

  return (
    <section className="ticket-camera" aria-label="Ticket QR scanner">
      <video ref={video} muted playsInline aria-label="Camera preview" />
      <p role="status">
        {ready
          ? 'Hold the ticket QR code inside the camera view.'
          : error
            ? 'Camera unavailable. You can enter the code below.'
            : 'Opening camera…'}
      </p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="button button-secondary"
        onClick={onClose}
      >
        Close camera
      </button>
    </section>
  )
}
