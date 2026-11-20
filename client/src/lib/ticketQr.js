export function ticketCodeFromQr(value) {
  if (typeof value !== 'string' || value.length > 64) return null
  const normalized = value.replace(/[-\s]/g, '').toUpperCase()
  if (!/^[A-F0-9]{16}$/.test(normalized)) return null
  return normalized.match(/.{4}/g).join('-')
}
