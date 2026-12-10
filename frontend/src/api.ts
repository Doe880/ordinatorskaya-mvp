const API_BASE = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000/api'

export function setToken(token: string | null) {
  if (token) localStorage.setItem('ordinatorskaya_token', token)
  else localStorage.removeItem('ordinatorskaya_token')
}

export function getToken() {
  return localStorage.getItem('ordinatorskaya_token')
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {})
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const response = await fetch(`${API_BASE}${path}`, { ...options, headers })
  const text = await response.text()
  let data: any = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!response.ok) {
    const detail = data?.detail || data?.message || `Ошибка запроса (${response.status})`
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail))
  }
  return data as T
}

export async function downloadAttachment(id: number, filename: string) {
  const token = getToken()
  const response = await fetch(`${API_BASE}/attachments/${id}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!response.ok) throw new Error('Не удалось скачать файл')
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
