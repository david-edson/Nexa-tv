// Teste de integração do backend NEXA TV com um provedor IPTV falso.
// Execute: npm run test:server
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import zlib from 'node:zlib'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'

process.env.NEXA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nexa-test-'))
process.env.CORS_ORIGINS = 'https://allowed.example'
const { server: api } = await import('../server/index.mjs')

const UA = 'IPTVSmartersPro'
let provider, providerPort, apiPort, P, A
let catalogMode = 'normal'
let resetCount = 0

const liveStreams = [{ stream_id: 1, name: 'Canal Um', category_id: '10', stream_icon: 'http://x/logo.png' }, { stream_id: 2, name: 'Canal Dois (HLS)', category_id: '10' }]

function listen(srv) { return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port))) }

before(async () => {
  provider = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    if (req.headers['user-agent'] !== UA) { res.writeHead(403); return res.end('ua') }
    if (/\/player_api\.php$/i.test(u.pathname)) {
      const ok = u.searchParams.get('username') === 'u' && u.searchParams.get('password') === 'p'
      const action = u.searchParams.get('action')
      const send = data => {
        const body = Buffer.from(JSON.stringify(data))
        if (/gzip/.test(req.headers['accept-encoding'] || '') && action === 'get_live_streams') {
          const gz = zlib.gzipSync(body)
          res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' }); return res.end(gz)
        }
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(body)
      }
      if (catalogMode === 'reset-once' && action === 'get_vod_streams' && resetCount === 0) {
        resetCount++
        req.socket.destroy()
        return
      }
      if (!action) return send(ok ? { user_info: { auth: 1, status: 'Active', exp_date: '1893456000' } } : { user_info: { auth: 0 } })
      if (catalogMode === 'partial' && ['get_vod_streams', 'get_series'].includes(action)) {
        res.writeHead(503); return res.end('provider unavailable')
      }
      if (catalogMode === 'failed' && ['get_live_streams', 'get_vod_streams', 'get_series'].includes(action)) {
        res.writeHead(503); return res.end('provider unavailable')
      }
      if (catalogMode === 'empty' && ['get_live_streams', 'get_vod_streams', 'get_series'].includes(action)) return send([])
      if (action === 'get_live_categories') return send([{ category_id: '10', category_name: 'Abertos' }])
      if (action === 'get_live_streams') return send(liveStreams)
      if (action === 'get_vod_categories') return send([{ category_id: '20', category_name: 'Ação' }])
      if (action === 'get_vod_streams') return send([{ stream_id: 5, name: 'Filme X', category_id: '20', container_extension: 'mp4' }])
      if (action === 'get_series_categories') return send([{ category_id: '30', category_name: 'Drama' }])
      if (action === 'get_series') return send([{ series_id: 7, name: 'Série Y', category_id: '30', cover: 'http://x/c.jpg' }])
      if (action === 'get_series_info') return send({
        info: { name: 'Série Y', plot: 'Enredo', genre: 'Drama', cast: 'A, B', rating: '8.1', backdrop_path: ['http://x/b.jpg'] },
        seasons: [{ season_number: 1, name: 'Primeira' }],
        episodes: { 1: [{ id: '101', episode_num: 2, title: 'Dois', season: 1, container_extension: 'mkv', info: { duration: '40:00', plot: 'ep2' } }, { id: '100', episode_num: 1, title: 'Um', season: 1, container_extension: 'mp4' }] }
      })
      return send([])
    }
    if (u.pathname === '/live/u/p/1.ts') { res.writeHead(200, { 'content-type': 'video/mp2t' }); return res.end('TSDATA') }
    if (u.pathname === '/live/u/p/2.ts') { res.writeHead(404); return res.end() }
    if (u.pathname === '/live/u/p/2.m3u8') {
      res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' })
      return res.end('#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n#EXTINF:4,\nseg/a.ts\n#EXTINF:4,\nhttp://127.0.0.1:' + providerPort + '/seg/b.ts?token=1&x=2\n')
    }
    if (u.pathname === '/live/u/p/seg/a.ts' || u.pathname === '/seg/b.ts') { res.writeHead(200, { 'content-type': 'video/mp2t' }); return res.end('SEG:' + u.pathname) }
    if (u.pathname === '/live/u/p/key.bin') { res.writeHead(200); return res.end('KEY') }
    if (u.pathname === '/movie/u/p/5.mp4') {
      const data = Buffer.from('0123456789')
      const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '')
      if (m) {
        const s = Number(m[1]), e = m[2] ? Number(m[2]) : data.length - 1
        res.writeHead(206, { 'content-type': 'video/mp4', 'content-range': `bytes ${s}-${e}/${data.length}`, 'content-length': e - s + 1, 'accept-ranges': 'bytes' })
        return res.end(data.subarray(s, e + 1))
      }
      res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': data.length }); return res.end(data)
    }
    if (u.pathname === '/redir') { res.writeHead(302, { location: '/final.bin' }); return res.end() }
    if (u.pathname === '/final.bin') { res.writeHead(200); return res.end('FINAL') }
    if (u.pathname === '/loop') { res.writeHead(302, { location: '/loop' }); return res.end() }
    if (u.pathname === '/list.m3u') { res.writeHead(200, { 'content-type': 'audio/x-mpegurl' }); return res.end('\uFEFF#EXTM3U\n#EXTINF:-1,Canal\nhttp://a/b.ts\n') }
    res.writeHead(404); res.end()
  })
  providerPort = await listen(provider)
  apiPort = await listen(api)
  P = `http://127.0.0.1:${providerPort}`
  A = `http://127.0.0.1:${apiPort}`
})

after(() => { provider.close(); api.close(); provider.closeAllConnections?.(); api.closeAllConnections?.() })

const post = (p, body, headers = {}) => fetch(A + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
let sid, connect

test('health', async () => {
  const r = await fetch(A + '/api/health'); const j = await r.json()
  assert.equal(r.status, 200); assert.equal(j.ok, true)
})

test('rejeita requisições cross-site e origens estranhas', async () => {
  assert.equal((await fetch(A + '/api/health', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)
  assert.equal((await fetch(A + '/api/health', { headers: { origin: 'http://evil.example' } })).status, 403)
  const native = await fetch(A + '/api/health', { headers: { origin: 'https://localhost', 'sec-fetch-site': 'cross-site' } })
  assert.equal(native.status, 200)
  assert.equal(native.headers.get('access-control-allow-origin'), 'https://localhost')
  const preflight = await fetch(A + '/api/xtream/connect', {
    method: 'OPTIONS',
    headers: {
      origin: 'https://localhost',
      'sec-fetch-site': 'cross-site',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type'
    }
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://localhost')
  const capacitorOrigin = await fetch(A + '/api/health', {
    headers: { origin: 'capacitor://localhost', 'sec-fetch-site': 'cross-site' }
  })
  assert.equal(capacitorOrigin.status, 200)
  assert.equal(capacitorOrigin.headers.get('access-control-allow-origin'), 'capacitor://localhost')
  const configuredOrigin = await fetch(A + '/api/health', {
    headers: { origin: 'https://allowed.example', 'sec-fetch-site': 'cross-site' }
  })
  assert.equal(configuredOrigin.status, 200)
  assert.equal((await fetch(A + '/api/health', { headers: { origin: 'http://localhost:5173' } })).status, 200)
})

test('connect: valida entrada e credenciais', async () => {
  assert.equal((await post('/api/xtream/connect', { server: P, username: '', password: '' })).status, 400)
  assert.equal((await post('/api/xtream/connect', { server: P, username: 'u', password: 'errada' })).status, 401)
  const bad = await fetch(A + '/api/xtream/connect', { method: 'POST', body: '{nao-json' })
  assert.equal(bad.status, 400)
})

test('connect: catálogo completo, gzip, validade e sessão estável', async () => {
  const r = await post('/api/xtream/connect', { server: P + '/', username: 'u', password: 'p' })
  connect = await r.json()
  assert.equal(r.status, 200)
  assert.equal(connect.liveCount, 2); assert.equal(connect.movieCount, 1); assert.equal(connect.seriesCount, 1)
  assert.match(connect.sessionId, /^[a-f0-9]{48}$/)
  assert.equal(connect.expiration, new Date(1893456000 * 1000).toLocaleDateString('pt-BR'))
  const live = connect.items.find(i => i.kind === 'live')
  assert.equal(live.group, 'Abertos'); assert.ok(live.url.endsWith('.ts'))
  sid = connect.sessionId
  const again = await (await post('/api/xtream/connect', { server: P, username: 'u', password: 'p' })).json()
  assert.equal(again.sessionId, sid, 'reconectar reutiliza a sessão')
  assert.ok(fs.existsSync(path.join(process.env.NEXA_DATA_DIR, 'sessions.json')), 'sessão persistida')
})

test('connect: recupera uma interrupção transitória na conexão com o provedor', async () => {
  catalogMode = 'reset-once'
  resetCount = 0
  try {
    const r = await post('/api/xtream/connect', { server: P, username: 'u', password: 'p' })
    const body = await r.json()
    assert.equal(r.status, 200)
    assert.equal(body.liveCount, 2)
    assert.equal(resetCount, 1)
  } finally {
    catalogMode = 'normal'
  }
})

test('connect paginado: retorna só metadados e serve páginas filtradas', async () => {
  const response = await post('/api/xtream/connect', { server: P, username: 'u', password: 'p', paged: true })
  const body = await response.json()
  assert.equal(response.status, 200)
  assert.equal(body.paged, true)
  assert.deepEqual(body.items, [])
  assert.deepEqual(body.catalogCounts, { live: 2, movie: 1, series: 1 })
  assert.deepEqual(body.catalogCategories, { live: ['Abertos'], movie: ['Ação'], series: ['Drama'] })

  const first = await fetch(`${A}/api/xtream/catalog/${body.sessionId}?kind=live&offset=0&limit=1`)
  const firstPage = await first.json()
  assert.equal(first.status, 200)
  assert.equal(firstPage.items.length, 1)
  assert.equal(firstPage.items[0].name, 'Canal Um')
  assert.equal(firstPage.total, 2)
  assert.equal(firstPage.hasMore, true)

  const filtered = await fetch(`${A}/api/xtream/catalog/${body.sessionId}?kind=live&group=${encodeURIComponent('Abertos')}&offset=1&limit=1`)
  const filteredPage = await filtered.json()
  assert.equal(filtered.status, 200)
  assert.equal(filteredPage.items[0].name, 'Canal Dois (HLS)')
  assert.equal(filteredPage.hasMore, false)
})

test('refresh de sessão Xtream reautentica e atualiza o catálogo paginado', async () => {
  const response = await post(`/api/xtream/session/${sid}/refresh`, { paged: true })
  const body = await response.json()
  assert.equal(response.status, 200)
  assert.equal(body.sessionId, sid)
  assert.equal(body.paged, true)
  assert.deepEqual(body.catalogCounts, { live: 2, movie: 1, series: 1 })
  const refreshed = await fetch(`${A}/api/xtream/catalog/${sid}?kind=live&offset=0&limit=1`)
  const page = await refreshed.json()
  assert.equal(refreshed.status, 200)
  assert.equal(page.items[0].name, 'Canal Um')
  assert.equal(page.total, 2)
})

test('connect: preserva caminho base do servidor Xtream', async () => {
  const r = await post('/api/xtream/connect', { server: `${P}/painel`, username: 'u', password: 'p' })
  const body = await r.json()
  assert.equal(r.status, 200)
  assert.equal(body.liveCount, 2)
})

test('connect: informa quando o provedor falha ao carregar o catálogo', async () => {
  catalogMode = 'failed'
  try {
    const r = await post('/api/xtream/connect', { server: P, username: 'u', password: 'p' })
    const body = await r.json()
    assert.equal(r.status, 502)
    assert.match(body.error, /não foi possível carregar o catálogo/)
    assert.match(body.error, /canais ao vivo/)
  } finally {
    catalogMode = 'normal'
  }
})

test('connect: preserva catálogo parcial e retorna avisos', async () => {
  catalogMode = 'partial'
  try {
    const r = await post('/api/xtream/connect', { server: P, username: 'u', password: 'p' })
    const body = await r.json()
    assert.equal(r.status, 200)
    assert.equal(body.liveCount, 2)
    assert.equal(body.items.length, 2)
    assert.equal(body.warnings.length, 2)
  } finally {
    catalogMode = 'normal'
  }
})

test('connect: não aceita catálogo vazio como conexão bem-sucedida', async () => {
  catalogMode = 'empty'
  try {
    const r = await post('/api/xtream/connect', { server: P, username: 'u', password: 'p' })
    const body = await r.json()
    assert.equal(r.status, 422)
    assert.match(body.error, /retornou 0 canais/)
  } finally {
    catalogMode = 'normal'
  }
})

test('mídia ao vivo .ts via proxy', async () => {
  const r = await fetch(`${A}/api/media/${sid}/live/1.ts`)
  assert.equal(r.status, 200); assert.equal(await r.text(), 'TSDATA')
})

test('live .ts com 404 cai no .m3u8 e reescreve playlist HLS', async () => {
  const r = await fetch(`${A}/api/media/${sid}/live/2.ts`)
  assert.equal(r.status, 200)
  const text = await r.text()
  assert.match(text, /#EXT-X-KEY:METHOD=AES-128,URI="\/api\/proxy\/live\?url=/)
  const lines = text.split('\n').filter(l => l && !l.startsWith('#'))
  assert.equal(lines.length, 2)
  for (const l of lines) assert.ok(l.startsWith('/api/proxy/live?url='), l)
  const seg = await fetch(A + lines[0]); assert.equal(await seg.text(), 'SEG:/live/u/p/seg/a.ts')
  const seg2 = await fetch(A + lines[1]); assert.equal(await seg2.text(), 'SEG:/seg/b.ts')
  const keyUri = /URI="([^"]+)"/.exec(text)[1]
  assert.equal(await (await fetch(A + keyUri)).text(), 'KEY')
})

test('filme com Range devolve 206 e content-range', async () => {
  const r = await fetch(`${A}/api/media/${sid}/movie/5.mp4`, { headers: { range: 'bytes=2-5' } })
  assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), 'bytes 2-5/10'); assert.equal(await r.text(), '2345')
})

test('detalhes da série com metadados e episódios ordenados', async () => {
  const r = await fetch(`${A}/api/xtream/series/${sid}/7`); const d = await r.json()
  assert.equal(r.status, 200)
  assert.equal(d.plot, 'Enredo'); assert.equal(d.backdrop, 'http://x/b.jpg'); assert.equal(d.rating, '8.1')
  assert.equal(d.seasons[0].name, 'Primeira')
  assert.deepEqual(d.episodesBySeason['1'].map(e => e.episodeNum), [1, 2])
  const ep2 = d.episodesBySeason['1'][1]
  assert.equal(ep2.duration, '40:00'); assert.equal(ep2.extension, 'mkv'); assert.equal(ep2.url, `/api/media/${sid}/series/101.mkv`)
})

test('redirecionamento é seguido e loop infinito é interrompido', async () => {
  const ok = await fetch(`${A}/api/proxy/live?url=${encodeURIComponent(P + '/redir')}`)
  assert.equal(await ok.text(), 'FINAL')
  const loop = await fetch(`${A}/api/proxy/live?url=${encodeURIComponent(P + '/loop')}`)
  assert.equal(loop.status, 502)
})

test('proxy recusa protocolos diferentes de http/https', async () => {
  const r = await fetch(`${A}/api/proxy/live?url=${encodeURIComponent('file:///etc/passwd')}`)
  assert.equal(r.status, 400)
})

test('proxy de lista M3U remove BOM', async () => {
  const r = await fetch(`${A}/api/proxy/m3u?url=${encodeURIComponent(P + '/list.m3u')}`)
  const t = await r.text(); assert.ok(t.startsWith('#EXTM3U'))
})

test('sessão inexistente retorna 401 e DELETE remove', async () => {
  assert.equal((await fetch(`${A}/api/media/${'a'.repeat(48)}/live/1.ts`)).status, 401)
  const d = await fetch(`${A}/api/xtream/session/${sid}`, { method: 'DELETE' }); assert.equal((await d.json()).removed, true)
  assert.equal((await fetch(`${A}/api/media/${sid}/live/1.ts`)).status, 401)
})
