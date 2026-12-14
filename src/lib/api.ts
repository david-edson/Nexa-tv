const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '')

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`
}

export const API_BASE = API_BASE_URL

type FetchOptions = RequestInit & { timeoutMs?: number; retries?: number; retryDelayMs?: number }

async function fetchWithTimeout(url: string, options: FetchOptions = {}): Promise<Response> {
  const { timeoutMs = 30000, retries = 0, retryDelayMs = 1000, ...fetchOptions } = options
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(url, { ...fetchOptions, signal: controller.signal })
    return response
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`Timeout (${timeoutMs}ms)`)
    }
    throw error
  } finally {
    clearTimeout(timeoutId)
  }
}

export async function apiFetch<T>(path: string, options: FetchOptions = {}): Promise<T> {
  const { retries = 2, retryDelayMs = 1500, ...fetchOptions } = options
  const url = apiUrl(path)
  let lastError: Error | null = null

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetchWithTimeout(url, { ...fetchOptions, timeoutMs: 45000 })
      
      if (!response.ok) {
        const errorText = await response.text().catch(() => '')
        throw new Error(`HTTP ${response.status}: ${errorText || response.statusText}`)
      }
      
      const contentType = response.headers.get('content-type') || ''
      if (contentType.includes('application/json')) {
        return await response.json()
      }
      return await response.text() as unknown as T
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))
      
      const isRetryable = lastError.message.includes('Timeout') ||
        lastError.message.includes('NetworkError') ||
        lastError.message.includes('Failed to fetch') ||
        lastError.message.startsWith('HTTP 5') ||
        lastError.message.startsWith('HTTP 429')
      
      if (attempt < retries && isRetryable) {
        const delay = retryDelayMs * Math.pow(2, attempt)
        console.warn(`[api] Tentativa ${attempt + 1} falhou: ${lastError.message}. Retentando em ${delay}ms...`)
        await new Promise(r => setTimeout(r, delay))
        continue
      }
      break
    }
  }
  throw lastError
}

export async function wakeBackend(): Promise<boolean> {
  if (!API_BASE_URL) return true
  try {
    const response = await fetchWithTimeout(`${API_BASE_URL}/api/health`, { timeoutMs: 10000 })
    return response.ok
  } catch {
    return false
  }
}

export async function ensureBackendAwake(onProgress?: (msg: string) => void): Promise<void> {
  if (!API_BASE_URL) return
  
  onProgress?.('Verificando conexão com o servidor...')
  let awake = await wakeBackend()
  
  if (!awake) {
    onProgress?.('Servidor dormindo. Acordando... (pode levar 30s no plano grátis)')
    for (let i = 0; i < 12; i++) {
      await new Promise(r => setTimeout(r, 3000))
      awake = await wakeBackend()
      if (awake) break
      onProgress?.(`Aguardando servidor... ${(i + 1) * 3}s`)
    }
  }
  
  if (!awake) {
    throw new Error('Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.')
  }
}