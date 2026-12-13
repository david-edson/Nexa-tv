// Teste do parser M3U (compila o TypeScript para uma pasta temporária e importa).
// Execute: npm run test:m3u
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'node_modules', '.tmp', 'm3u-test')
fs.rmSync(out, { recursive: true, force: true })
execFileSync(process.execPath, [
  path.join(root, 'node_modules/typescript/bin/tsc'), path.join(root, 'src/lib/m3u.ts'),
  '--outDir', out, '--module', 'esnext', '--target', 'es2020', '--moduleResolution', 'bundler', '--skipLibCheck', '--strict'
], { stdio: 'inherit' })
fs.writeFileSync(path.join(out, 'package.json'), '{"type":"module"}')
const { parseM3U, parseEpisodeInfo, detectMediaKind, groupSeriesItems } = await import(pathToFileURL(path.join(out, 'lib/m3u.js')).href)

const SAMPLE = `\uFEFF#EXTM3U
#EXTINF:-1 tvg-id="g" tvg-logo="http://l/g.png" group-title="CANAIS | FILMES E SÉRIES",Telecine, Ação HD
http://h/live/u/p/1.ts
#EXTINF:-1 group-title="Filmes | Ação",Matrix
http://h/movie/u/p/2.mp4
#EXTINF:-1 group-title="Séries | Drama",Dark S01E02 - Segredos
http://h/series/u/p/3.mkv
#EXTINF:-1 group-title="Séries | Drama",Dark S01E01
http://h/series/u/p/4.mkv
#EXTINF:-1 group-title="Séries | Drama",Dark S02E01
http://h/series/u/p/5.mkv
#EXTINF:-1 group-title="Esportes",Série A - Jogo 1
http://h/live/u/p/6.ts
#EXTINF:-1,Sem grupo
http://h/x.m3u8
`

test('nome com vírgula e grupo com "|" são preservados', () => {
  const items = parseM3U(SAMPLE, 'p1')
  const tele = items.find(i => i.name.startsWith('Telecine'))
  assert.equal(tele.name, 'Telecine, Ação HD')
  assert.equal(tele.group, 'CANAIS | FILMES E SÉRIES')
  assert.equal(tele.kind, 'live', 'grupo de canais não vira filme')
  assert.equal(tele.logo, 'http://l/g.png')
})

test('classificação filme / ao vivo / sem grupo', () => {
  const items = parseM3U(SAMPLE, 'p1')
  assert.equal(items.find(i => i.name === 'Matrix').kind, 'movie')
  assert.equal(items.find(i => i.name === 'Série A - Jogo 1').kind, 'live')
  assert.equal(items.find(i => i.name === 'Sem grupo').group, 'Outros')
})

test('importa classificação etária explícita de M3U e ignora nota ambígua', () => {
  const items = parseM3U(`#EXTM3U
#EXTINF:-1 group-title="Filmes" age-rating="12",Filme para 12
http://h/movie/1.mp4
#EXTINF:-1 group-title="Filmes" tvg-rating="TV-14",Filme para 14
http://h/movie/2.mp4
#EXTINF:-1 group-title="Filmes" tvg-rating="8.5",Nota de avaliação
http://h/movie/3.mp4
#EXTINF:-1 group-title="Filmes" rating="10",Nota ambígua
http://h/movie/4.mp4
`)
  assert.equal(items.find(i => i.name === 'Filme para 12').rating, '12 anos')
  assert.equal(items.find(i => i.name === 'Filme para 14').rating, 'TV-14')
  assert.equal(items.find(i => i.name === 'Nota de avaliação').rating, undefined)
  assert.equal(items.find(i => i.name === 'Nota ambígua').rating, undefined)
})

test('episódios agrupados em uma série com temporadas ordenadas', () => {
  const items = parseM3U(SAMPLE, 'p1')
  const series = items.filter(i => i.kind === 'series')
  assert.equal(series.length, 1)
  const d = series[0].embeddedSeries
  assert.equal(series[0].name, 'Dark')
  assert.deepEqual(d.seasons.map(s => s.seasonNumber), [1, 2])
  assert.deepEqual(d.episodesBySeason['1'].map(e => e.episodeNum), [1, 2])
  assert.equal(d.episodesBySeason['1'][1].title, 'Segredos')
  assert.equal(d.episodesBySeason['1'][0].extension, 'mkv')
})

test('agrupar de novo é idempotente e ids são únicos entre listas', () => {
  const a = parseM3U(SAMPLE, 'aaaa'), b = parseM3U(SAMPLE, 'bbbb')
  assert.deepEqual(groupSeriesItems(a, 'zzzz').map(i => i.id), a.map(i => i.id))
  const ids = new Set([...a, ...b].map(i => i.id))
  assert.equal(ids.size, a.length + b.length)
})

test('itens Xtream mantêm o tipo do servidor (ex.: canal 24h com nome de série)', () => {
  const items = [{ id: '1', name: 'Friends S01E01 24H', group: 'Séries 24h', url: '/api/media/x/live/1.ts', kind: 'live', sessionId: 'x', streamId: '1' }]
  assert.equal(groupSeriesItems(items)[0].kind, 'live')
})

test('padrões de episódio', () => {
  assert.deepEqual(parseEpisodeInfo('Lost 2x05 Título'), { seriesName: 'Lost', season: 2, episodeNum: 5, episodeTitle: 'Título' })
  assert.equal(parseEpisodeInfo('Globo HD'), null)
  assert.equal(parseEpisodeInfo('Filme 1920x1080'), null)
  assert.equal(detectMediaKind('Canal', 'Outros', 'http://a/b.mp4'), 'movie')
})

test('desempenho: 60 mil itens em menos de 2 s', () => {
  let s = '#EXTM3U\n'
  for (let i = 0; i < 60000; i++) s += `#EXTINF:-1 tvg-id="${i}" tvg-logo="http://l/${i}.png" group-title="Canais ${i % 50}",Canal ${i}\nhttp://h/live/u/p/${i}.ts\n`
  const t = Date.now(); const items = parseM3U(s, 'perf'); const ms = Date.now() - t
  assert.equal(items.length, 60000); assert.ok(ms < 2000, `demorou ${ms}ms`)
})
