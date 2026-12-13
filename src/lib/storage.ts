import type { Playlist } from '../types'

const LEGACY_KEY = 'nexa-tv-playlists-v1'
const FAV_KEY = 'nexa-tv-favorites-v1'
const DB_NAME = 'nexa-tv-local'
const DB_VERSION = 1
const STORE = 'library'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB indisponível'))
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Falha ao abrir armazenamento'))
  })
}

async function readFromDatabase(db: IDBDatabase): Promise<Playlist[] | undefined> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).get('playlists')
    request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result as Playlist[] : undefined)
    request.onerror = () => reject(request.error || new Error('Falha ao ler biblioteca'))
  })
}

async function writeToDatabase(db: IDBDatabase, items: Playlist[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(items, 'playlists')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error || new Error('Falha ao salvar biblioteca'))
    tx.onabort = () => reject(tx.error || new Error('Salvamento cancelado'))
  })
}

// IndexedDB evita serializar e gravar catálogos grandes de forma síncrona no navegador.
export async function loadPlaylists(): Promise<Playlist[]> {
  try {
    const db = await openDatabase()
    const saved = await readFromDatabase(db)
    if (saved) { db.close(); return saved }
    // Migra a biblioteca antiga uma única vez, preservando as listas existentes.
    const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || '[]') as Playlist[]
    if (Array.isArray(legacy) && legacy.length) await writeToDatabase(db, legacy)
    db.close()
    return Array.isArray(legacy) ? legacy : []
  } catch {
    try { return JSON.parse(localStorage.getItem(LEGACY_KEY) || '[]') as Playlist[] } catch { return [] }
  }
}

export async function savePlaylists(items: Playlist[]): Promise<void> {
  const db = await openDatabase()
  try { await writeToDatabase(db, items) } finally { db.close() }
}

export function loadFavorites(): string[] {
  try { return JSON.parse(localStorage.getItem(FAV_KEY) || '[]') as string[] } catch { return [] }
}
export function saveFavorites(items: string[]) {
  localStorage.setItem(FAV_KEY, JSON.stringify(items))
}

// crypto.randomUUID só existe em contextos seguros (localhost/HTTPS); em http://IP-da-rede cairia aqui.
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes)
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256)
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}
