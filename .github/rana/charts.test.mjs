import test from 'node:test'
import assert from 'node:assert/strict'
import {refreshCharts} from './charts.mjs'

const NOW = Date.UTC(2026, 11, 16, 12)
const OLD = NOW - 86_400_000
const TYPES = ['movie', 'tv', 'top250', 'fresh', 'showing']
const COUNTS = {movie:50, tv:50, top250:250, fresh:50, showing:17}
const BASE = {movie:1_000_000, tv:2_000_000, top250:3_000_000, fresh:4_000_000, showing:5_000_000}
const cover = id => 'https://img3.doubanio.com/view/photo/s_ratio_poster/public/p' + id + '.jpg'

function oldBoard() {
  const board = {at:OLD, topAt:OLD - 1, freshAt:OLD - 2, showingAt:OLD - 3}
  for (const type of TYPES) board[type] = Array.from({length:COUNTS[type]}, (_, i) => {
    const id = String(BASE[type] + i)
    return {id, title:'Old ' + type + ' ' + i, year:type === 'top250' ? '1994' : '2026', cover:cover(id), rate:'7.5', rank:i + 1,
      posters:['https://images.example-cdn.com/' + id + '.jpg'], film:{id:'film-' + id}}
  })
  return board
}

function subjects(type, count = COUNTS[type]) {
  return Array.from({length:count}, (_, i) => {
    const id = String(BASE[type] + i)
    return {id, title:'Updated ' + type + ' ' + i, year:'2026', cover:cover(id), rate:'8.2', url:'https://movie.douban.com/subject/' + id + '/'}
  })
}

function collection(type, start, total = COUNTS[type]) {
  const rows = subjects(type, total).slice(start, start + 50).map((item, offset) => {
    const {rate, cover:url, year, ...rest} = item
    return type === 'top250' ? {...rest, rank:start + offset + 1, cover_url:url, type:'movie', card_subtitle:'1994 / USA / Drama', rating:{max:10, value:9.1}}
      : {...rest, year, type:'movie', cover:{url}, rating:{max:10, value:8.2}}
  })
  return {start, count:50, total, subject_collection:{id:type === 'top250' ? 'movie_top250' : 'movie_showing'}, subject_collection_items:rows}
}

function fixtureGet(overrides = {}, metadata) {
  const calls = []
  const get = async (value, referer) => {
    const url = new URL(value)
    calls.push({url, referer})
    let type
    let doc
    if (url.pathname === '/j/search_subjects') {
      type = url.searchParams.get('tag') === '最新' ? 'fresh' : url.searchParams.get('type')
      doc = {subjects:subjects(type)}
    } else if (url.pathname.includes('/subject_collection/movie_top250/')) {
      type = 'top250'
      doc = collection(type, Number(url.searchParams.get('start')))
    } else if (url.pathname.includes('/subject_collection/movie_showing/')) {
      type = 'showing'
      doc = collection(type, Number(url.searchParams.get('start')))
    } else {
      if (metadata) return metadata(url, referer)
      throw new Error('No metadata fixture for this URL')
    }
    if (overrides[type]) return overrides[type](doc, url)
    return doc
  }
  get.calls = calls
  return get
}

function freeze(value) {
  if (value && typeof value === 'object') { Object.freeze(value); for (const child of Object.values(value)) freeze(child) }
  return value
}

test('daily charts preserve exact subject associations and output only static metadata', async () => {
  const board = oldBoard()
  const original = structuredClone(board)
  const moved = board.top250[0]
  const get = fixtureGet({
    movie:doc => {
      doc.subjects[0] = {...doc.subjects[0], id:moved.id, title:'  <b>Updated classic</b>\n', year:undefined,
        film:{id:'REMOTE_PRIVATE_REFERENCE'}, posters:['https://unrelated.example-cdn.com/untrusted.jpg'], comments:[{secret:'PRIVATE_SENTINEL'}]}
      doc.subjects[1] = {...doc.subjects[1], id:'9000001', title:board.movie[1].title}
      return doc
    },
  })
  const result = await refreshCharts(freeze(board), {now:NOW, get})
  assert.deepEqual(result.updated, ['movie', 'tv', 'fresh', 'showing'])
  assert.deepEqual(result.failed, [])
  assert.deepEqual(Object.keys(result.board), ['at', 'topAt', 'freshAt', 'showingAt', 'movieAt','tvAt', ...TYPES])
  assert.equal(result.board.at, NOW)
  assert.equal(result.board.freshAt, NOW)
  assert.equal(result.board.showingAt, NOW)
  assert.equal(result.board.topAt, original.topAt)
  assert.deepEqual(result.board.top250, original.top250)
  assert.equal(result.board.movie.length, 50)
  assert.equal(result.board.tv.length, 50)
  assert.equal(result.board.fresh.length, 50)
  assert.equal(result.board.showing.length, 17)
  const first = result.board.movie[0]
  assert.equal(first.title, 'Updated classic')
  assert.equal(first.year, moved.year)
  assert.deepEqual(first.film, moved.film)
  assert.deepEqual(first.posters, moved.posters)
  assert.equal(result.board.movie[1].film, undefined, 'matching title alone must not create a film link')
  assert.equal(JSON.stringify(result).includes('PRIVATE_'), false)
  assert.deepEqual(board, original, 'input remains unchanged')
  assert.equal(get.calls.length, 4)
  assert.equal(get.calls.some(call => call.url.pathname.includes('top250')), false)
})

test('invalid daily charts fail independently and retain their previous data', async t => {
  const cases = [
    ['movie', 'partial', doc => ({subjects:doc.subjects.slice(0, 49)})],
    ['tv', 'duplicates', doc => { doc.subjects[1].id = doc.subjects[0].id; return doc }],
    ['fresh', 'out of range rating', doc => { doc.subjects[0].rate = '19.9'; return doc }],
    ['fresh', 'non-finite rating', doc => { doc.subjects[0].rate = NaN; return doc }],
    ['showing', 'empty', () => collection('showing', 0, 0)],
    ['movie', 'bad cover', doc => { doc.subjects[0].cover = 'javascript:alert(1)'; return doc }],
    ['tv', 'bad id', doc => { doc.subjects[0].id = '../900001'; return doc }],
    ['fresh', 'empty title', doc => { doc.subjects[0].title = ' '; return doc }],
    ['movie', 'wrong kind', doc => { doc.subjects[0].type = 'book'; return doc }],
    ['tv', 'invalid year', doc => { doc.subjects[0].year = '2030-2100'; return doc }],
    ['showing', 'network failure', () => { throw new Error('upstream unavailable') }],
  ]
  for (const [type, name, override] of cases) await t.test(type + ': ' + name, async () => {
    const original = oldBoard()
    const result = await refreshCharts(original, {now:NOW, get:fixtureGet({[type]:override})})
    assert.deepEqual(result.failed, [type])
    assert.equal(result.updated.length, 3)
    assert.deepEqual(result.board[type], original[type])
    assert.deepEqual(result.board.top250, original.top250)
    assert.equal(result.board.at, type === 'movie' || type === 'tv' ? OLD : NOW)
    assert.equal(result.board.tvAt,type==='tv'?OLD:NOW)
    assert.equal(result.board.movieAt,type==='movie'?OLD:NOW)
    if (type === 'fresh') assert.equal(result.board.freshAt, original.freshAt)
    if (type === 'showing') assert.equal(result.board.showingAt, original.showingAt)
  })
})

test('weekly Top 250 requires all five correct pages before replacement', async () => {
  const get = fixtureGet()
  const result = await refreshCharts(oldBoard(), {weekly:true, now:NOW, get})
  assert.deepEqual(result.failed, [])
  assert.deepEqual(result.updated, ['movie', 'tv', 'fresh', 'showing', 'top250'])
  assert.deepEqual(get.calls.filter(call => call.url.pathname.includes('movie_top250')).map(call => Number(call.url.searchParams.get('start'))), [0, 50, 100, 150, 200])
  assert.equal(result.board.top250.length, 250)
  assert.equal(result.board.topAt, NOW)
  assert.deepEqual(result.board.top250.map(item => item.rank), Array.from({length:250}, (_, i) => i + 1))
  assert.equal(result.board.top250[249].year, '1994')
  assert.deepEqual(result.board.top250[249].film, {id:'film-3000249'})
})

test('Top 250 never publishes partial, replayed, duplicated, or mismatched pages', async t => {
  const cases = [
    ['missing page', doc => { if (doc.start === 100) throw new Error('page failed'); return doc }],
    ['short final page', doc => { if (doc.start === 200) doc.subject_collection_items.pop(); return doc }],
    ['replayed page', doc => doc.start === 100 ? collection('top250', 50) : doc],
    ['duplicated subjects', doc => { if (doc.start === 50) doc.subject_collection_items[0].id = String(BASE.top250); return doc }],
    ['incorrect ranks', doc => { if (doc.start === 50) doc.subject_collection_items[0].rank = 1; return doc }],
    ['changed total', doc => { if (doc.start === 200) doc.total = 251; return doc }],
    ['wrong collection', doc => { doc.subject_collection.id = 'movie_hot_gaia'; return doc }],
  ]
  for (const [name, override] of cases) await t.test(name, async () => {
    const original = oldBoard()
    const result = await refreshCharts(original, {weekly:true, now:NOW, get:fixtureGet({top250:override})})
    assert.deepEqual(result.failed, ['top250'])
    assert.deepEqual(result.board.top250, original.top250)
    assert.equal(result.board.topAt, original.topAt)
    assert.equal(result.updated.length, 4)
  })
})

test('showing supports complete bounded pagination, and rejects truncated or excessive lists', async () => {
  const original = oldBoard()
  const full = fixtureGet({showing:(_doc, url) => collection('showing', Number(url.searchParams.get('start')), 67)})
  const complete = await refreshCharts(original, {now:NOW, get:full})
  assert.equal(complete.board.showing.length, 67)
  assert.deepEqual(complete.failed, [])
  assert.equal(full.calls.filter(call => call.url.pathname.includes('movie_showing')).length, 2)
  const partial = fixtureGet({showing:(_doc, url) => {
    const doc = collection('showing', Number(url.searchParams.get('start')), 67)
    if (doc.start) doc.subject_collection_items.pop()
    return doc
  }})
  const failed = await refreshCharts(original, {now:NOW, get:partial})
  assert.deepEqual(failed.failed, ['showing'])
  assert.deepEqual(failed.board.showing, original.showing)
  const excessive = fixtureGet({showing:() => collection('showing', 0, 151)})
  const capped = await refreshCharts(original, {now:NOW, get:excessive})
  assert.deepEqual(capped.failed, ['showing'])
  assert.equal(excessive.calls.filter(call => call.url.pathname.includes('movie_showing')).length, 1)
})

test('year enrichment is bounded, deduplicated and accepts only exact subject metadata', async () => {
  const original = {at:OLD, topAt:OLD, freshAt:OLD, showingAt:OLD, movie:[], tv:[], top250:[], fresh:[], showing:[]}
  const withoutYears = doc => { for (const item of doc.subjects) delete item.year; return doc }
  const get = fixtureGet({movie:withoutYears, tv:withoutYears, fresh:doc => {
    withoutYears(doc)
    doc.subjects[0].id = String(BASE.movie)
    return doc
  }}, url => {
    if (url.pathname.includes('/subject_collection/')) {
      const name = url.pathname.includes('tv_hot') ? 'tv_hot' : 'movie_hot_gaia'
      return {subject_collection:{id:name}, subject_collection_items:[{id:String(name === 'tv_hot' ? BASE.tv : BASE.movie), year:'2024'}]}
    }
    const id = url.pathname.split('/').at(-1)
    if (id === String(BASE.movie + 1)) return {id:'9999999', year:'1999'}
    if (id === String(BASE.movie + 2)) return {id, year:'2001', film:{id:'UNTRUSTED_REFERENCE'}}
    throw new Error('metadata unavailable')
  })
  const result = await refreshCharts(original, {now:NOW, get})
  assert.deepEqual(result.failed, [])
  assert.equal(get.calls.length, 4 + 8, 'at most eight supplementary requests')
  assert.equal(result.board.movie[0].year, '2024')
  assert.equal(result.board.fresh[0].year, '2024')
  assert.equal(result.board.tv[0].year, '2024')
  assert.equal(result.board.movie[1].year, '', 'wrong subject metadata must not attach')
  assert.equal(result.board.movie[2].year, '2001')
  assert.equal(result.board.movie[2].film, undefined)
  const detailIds = get.calls.filter(call => /\/v2\/(?:movie|tv)\/\d+$/.test(call.url.pathname)).map(call => call.url.pathname.split('/').at(-1))
  assert.equal(new Set(detailIds).size, detailIds.length)
})

test('keeps safe poster fallbacks and film ids while omitting unrelated inherited fields', async () => {
  const original = oldBoard()
  original.privateData = 'PRIVATE_SENTINEL'
  original.movie[0].film.account = 'PRIVATE_SENTINEL'
  original.movie[0].comments = ['PRIVATE_SENTINEL']
  original.movie[0].posters.push('https://localhost/private.jpg', 'https://127.0.0.1/private.jpg', 'file:///private.jpg', 'https://images.example-cdn.com/a?token=PRIVATE_SENTINEL')
  const result = await refreshCharts(original, {now:NOW, get:async () => { throw new Error('offline') }})
  assert.deepEqual(result.failed, ['movie', 'tv', 'fresh', 'showing'])
  assert.deepEqual(result.updated, [])
  assert.deepEqual(result.board.movie[0].film, {id:'film-1000000'})
  assert.deepEqual(result.board.movie[0].posters, ['https://images.example-cdn.com/1000000.jpg'])
  assert.equal(JSON.stringify(result).includes('PRIVATE_SENTINEL'), false)
})

test('invalid configuration fails before any fetch', async () => {
  let calls = 0
  const get = async () => { calls++; throw new Error('unexpected') }
  for (const options of [{now:NaN}, {now:-1}, {weekly:'true'}, {get:null}]) await assert.rejects(refreshCharts(oldBoard(), {now:NOW, get, ...options}), TypeError)
  assert.equal(calls, 0)
})


test('TV migrates twenty slots to fifty and refuses later truncated responses', async () => {
  const board = oldBoard()
  board.tv = board.tv.slice(0, 20)
  const get = fixtureGet()
  const result = await refreshCharts(board, {now:NOW, get})
  assert.equal(result.board.tv.length, 50)
  assert.deepEqual(result.board.tv.map(x => x.rank), Array.from({length:50}, (_, i) => i + 1))
  assert.deepEqual(result.board.tv[19].film, board.tv[19].film)
  assert.equal(result.board.tv[20].film, undefined)
  assert.equal(get.calls.find(x => x.url.searchParams.get('type') === 'tv').url.searchParams.get('page_limit'), '50')
  const truncated = await refreshCharts(result.board, {now:NOW + 1, get:fixtureGet({tv:doc => ({subjects:doc.subjects.slice(0,20)})})})
  assert.deepEqual(truncated.failed, ['tv'])
  assert.deepEqual(truncated.board.tv, result.board.tv)
  assert.equal(truncated.board.at, result.board.at)
})
