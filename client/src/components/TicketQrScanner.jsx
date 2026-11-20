import { useEffect, useRef, useState } from 'react'
import { cameraErrorMessage, ticketCodeFromQr } from '../lib/ticketQr'

export default function TicketQrScanner({ onDetected, onClose }) {
  const video = useRef(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const camera = {
      active: true,
      scanner: null,
      stream: null,
      detected: false,
    }
    const stop = () => {
      camera.scanner?.destroy()
      camera.stream?.getTracks().forEach((track) => track.stop())
    }
    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError(
          'Camera access requires HTTPS or localhost and a supported browser. You can enter the ticket code instead.',
        )
        return
      }
      let stage = 'decoder'
      try {
        const { default: QrScanner } = await import('qr-scanner')
        if (!camera.active) return
        stage = 'camera'
        camera.stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (!camera.active) {
          stop()
          return
        }
        video.current.srcObject = camera.stream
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
        if (!camera.active) stop()
        else setReady(true)
      } catch (failure) {
        stop()
        if (camera.active) setError(cameraErrorMessage(failure, stage))
      }
    }
    start()
    const onHidden = () => {
      if (document.hidden) onClose()
    }
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      camera.active = false
      stop()
      document.removeEventListener('visibilitychange', onHidden)
    }
  }, [onDetected, onClose])

  return (
    <section className="ticket-camera" aria-label="Ticket QR scanner">
      <video
        ref={video}
        muted
        playsInline
        aria-label="Camera preview"
        style={{ display: error && !ready ? 'none' : undefined }}
      />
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
