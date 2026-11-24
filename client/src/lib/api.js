export class ApiError extends Error {
  constructor(message, status = 0, code) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export async function apiRequest(path, { responseType, ...options } = {}) {
  let response
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers: {
        ...options.headers,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      signal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(15000)])
        : AbortSignal.timeout(15000),
    })
  } catch {
    throw new ApiError(
      'Unable to reach UniEvent. Check your connection and try again.',
    )
  }
  if (response.ok && responseType === 'csv') {
    if (
      !/^text\/csv(?:;|$)/i.test(response.headers.get('content-type') ?? '')
    ) {
      throw new ApiError(
        'The server did not return a CSV file.',
        response.status,
      )
    }
    try {
      return await response.blob()
    } catch {
      throw new ApiError('Unable to download the CSV file. Try again.')
    }
  }
  let data
  try {
    data = await response.json()
  } catch {
    throw new ApiError(
      'UniEvent is temporarily unavailable. Please try again.',
      response.status,
    )
  }
  if (!response.ok)
    throw new ApiError(
      data.message || 'Something went wrong. Please try again.',
      response.status,
      data.code,
    )
  return data
}
