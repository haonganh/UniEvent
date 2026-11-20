export function ticketCodeFromQr(value) {
  if (typeof value !== 'string' || value.length > 64) return null
  const normalized = value.replace(/[-\s]/g, '').toUpperCase()
  if (!/^[A-F0-9]{16}$/.test(normalized)) return null
  return normalized.match(/.{4}/g).join('-')
}

export function cameraErrorMessage(failure, stage) {
  if (stage === 'decoder') {
    return 'The QR scanner could not be loaded. Reload this page and try again.'
  }
  switch (failure?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'Camera access is blocked. Allow camera access for this site in your browser. If it is already allowed, check Windows camera privacy permissions.'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera was found. Connect or enable a webcam, then try again.'
    case 'NotReadableError':
    case 'TrackStartError':
      return 'The camera could not be started. Close other apps using it and check that the webcam privacy shutter is open.'
    case 'OverconstrainedError':
      return 'This camera does not support the requested settings. Try another webcam or enter the ticket code.'
    case 'AbortError':
      return 'The camera request was interrupted. Close the scanner and try again.'
    default:
      return 'Unable to start the camera. Try the Windows Camera app to check the webcam, or enter the ticket code instead.'
  }
}
