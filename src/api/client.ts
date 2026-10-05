// Thin fetch wrapper for the real backend (proxied by nginx under /api/*).
export class ApiError extends Error {
  status: number
  // Parsed JSON error body, when the response had one — e.g. the schedule endpoints' 409
  // { error: 'conflict', conflicts: [...] } payload that callers need beyond just the message.
  body?: unknown
  constructor(message: string, status = 404, body?: unknown) {
    super(message)
    this.status = status
    this.body = body
  }
}

export async function http<T>(path: string, init?: RequestInit): Promise<T> {
  // FormData (file uploads) must NOT get a manual Content-Type — fetch sets the multipart
  // boundary itself, and overriding it here would break the upload.
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData
  const res = await fetch(path, {
    credentials: 'include',
    headers: init?.body && !isFormData ? { 'Content-Type': 'application/json' } : undefined,
    ...init,
  })
  if (!res.ok) {
    let message = res.statusText
    let body: unknown
    try {
      body = await res.json()
      message = (body as { error?: string })?.error ?? message
    } catch {
      // ignore
    }
    throw new ApiError(message, res.status, body)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}
