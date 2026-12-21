import https from 'node:https'
import dns from 'node:dns'

const CHARTS = ['movie', 'tv', 'top250', 'fresh', 'showing']
const REF = 'https://movie.douban.com/'
const MOBILE_REF = 'https://m.douban.com/movie/'
const MAX_BYTES = 2_500_000
const TIMEOUT_MS = 10_000
const METADATA_BUDGET = 8
const PAGE_SIZE = 50
const SHOWING_LIMIT = 150
const own = (value, key) => Object.hasOwn(value, key)
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const validId = value => (typeof value === 'string' || (typeof value === 'number' && Number.isSafeInteger(value))) && /^[1-9]\d{4,11}$/.test(String(value))
const fail = () => { throw new Error('Invalid or incomplete Douban chart') }

function publicIPv4(address) {
  const octets = address.split('.').map(Number)
  if (octets.length !== 4 || octets.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a, b, c] = octets
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113))
}

export function publicLookup(host, options, callback) {
  dns.lookup(host, {family:4, all:true}, (error, addresses) => {
    if (error) return callback(error)
    if (!addresses.length || addresses.some(item => !publicIPv4(item.address))) return callback(new Error('Non-public address refused'))
    if (options?.all) callback(null, addresses)
    else callback(null, addresses[0].address, 4)
  })
}

function doubanURL(value) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || !['movie.douban.com', 'm.douban.com'].includes(url.hostname) ||
    url.username || url.password || url.port || url.hash) throw new Error('Unsupported request URL')
  return url
}

// No cookies, credentials, proxy, redirects, or arbitrary request destinations.
export async function secureJSON(value, referer) {
  const url = doubanURL(value)
  const ref = doubanURL(referer)
  if (!/^\/(?:j\/search_subjects|rexxar\/api\/v2\/(?:subject_collection\/(?:movie_top250|movie_soon|movie_showing|movie_hot_gaia|tv_hot)\/items|(?:movie|tv)\/[1-9]\d{4,11}))$/.test(url.pathname)) {
    throw new Error('Unsupported metadata endpoint')
  }
  return new Promise((resolve, reject) => {
    let finished = false
    let timer
    let response
    const finish = (error, result) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      if (error) {
        response?.destroy()
        request.destroy()
        reject(error)
      } else resolve(result)
    }
    const request = https.request(url, {
      method:'GET', family:4, lookup:publicLookup,
      headers:{Accept:'application/json', 'Accept-Encoding':'identity', Referer:ref.href, 'User-Agent':'Rana-Chart-Maintenance/1.0'},
    }, res => {
      response = res
      const length = res.headers['content-length']
      const contentType = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
      if (res.statusCode !== 200 || !/^(?:application|text)\/(?:[a-z0-9.-]+\+)?json$/.test(contentType) ||
        (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity') ||
        (length !== undefined && (!/^\d+$/.test(length) || Number(length) > MAX_BYTES))) return finish(new Error('Unexpected metadata response'))
      const chunks = []
      let bytes = 0
      res.on('data', chunk => {
        bytes += chunk.length
        if (bytes > MAX_BYTES) return finish(new Error('Metadata response too large'))
        chunks.push(chunk)
      })
      res.on('error', error => finish(error))
      res.on('aborted', () => finish(new Error('Incomplete metadata response')))
      res.on('end', () => {
        if (!res.complete) return finish(new Error('Incomplete metadata response'))
        try {
          const text = new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks))
          finish(null, JSON.parse(text))
        } catch { finish(new Error('Invalid JSON response')) }
      })
    })
    timer = setTimeout(() => finish(new Error('Metadata request timed out')), TIMEOUT_MS)
    request.on('error', error => finish(error))
    request.end()
  })
}

function text(value) {
  if (typeof value !== 'string' || value.length > 600) return ''
  const result = value.normalize('NFC').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/gu, ' ').trim()
  return result.length <= 300 ? result : ''
}

function imageURL(value, doubanOnly = false) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\u0000-\u001f\u007f]/u.test(value)) return ''
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
      !/^[a-z0-9.-]+$/.test(host) || !host.includes('.') ||
      /(?:^|\.)(?:localhost|local|internal|test|invalid|example)$/.test(host) ||
      (/^[\d.]+$/.test(host) && !publicIPv4(host)) ||
      [...url.searchParams.keys()].some(key => /(?:token|secret|password|credential|authorization|signature|session|api[_-]?key)/i.test(key))) return ''
    if (doubanOnly && !/^img\d*\.doubanio\.com$/.test(host)) return ''
    return url.href
  } catch { return '' }
}

function year(value, maxYear) {
  if ((typeof value !== 'string' && typeof value !== 'number') || !/^\d{4}$/.test(String(value))) return ''
  const number = Number(value)
  return number >= 1880 && number <= maxYear ? String(value) : ''
}

function sourceYear(item, maxYear) {
  if (item.year !== undefined && item.year !== null && item.year !== '') {
    const result = year(item.year, maxYear)
    if (!result) fail()
    return result
  }
  const match = typeof item.card_subtitle === 'string' && item.card_subtitle.match(/^\s*(\d{4})(?=\s|\/|$)/)
  return match ? year(match[1], maxYear) : ''
}

function rating(value) {
  if (value === '' || value === null || value === undefined || value === 0 || value === '0') return ''
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^\d{1,2}(?:\.\d{1,2})?$/.test(String(value))) fail()
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0 || number > 10) fail()
  return number > 0 ? number.toFixed(1) : ''
}

function previousEntry(item, maxYear) {
  if (!object(item) || !validId(item.id) || !text(item.title) || !Number.isSafeInteger(item.rank) || item.rank < 1) return null
  let rate = ''
  try { rate = rating(item.rate) } catch {}
  const entry = {id:String(item.id), title:text(item.title), year:year(item.year, maxYear), cover:imageURL(item.cover), rate, rank:item.rank}
  if (Array.isArray(item.posters)) {
    const posters = [...new Set(item.posters.map(url => imageURL(url)).filter(Boolean))].slice(0, 12)
    if (posters.length) entry.posters = posters
  }
  if (object(item.film) && typeof item.film.id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(item.film.id)) entry.film = {id:item.film.id}
  return entry
}

function previousBoard(input, maxYear) {
  const result = {}
  for (const key of ['at', 'topAt', 'freshAt', 'showingAt']) result[key] = Number.isSafeInteger(input[key]) && input[key] >= 0 ? input[key] : 0
  for (const field of ['movieAt','tvAt']) result[field] = Number.isSafeInteger(input[field]) && input[field] > 0 ? input[field] : result.at
  for (const type of CHARTS) result[type] = Array.isArray(input[type]) ? input[type].map(item => previousEntry(item, maxYear)).filter(Boolean) : []
  return result
}

function catalogIndex(board) {
  const index = new Map()
  for (const type of CHARTS) for (const entry of board[type]) {
    const prior = index.get(entry.id)
    if (!prior) index.set(entry.id, {...entry, filmIds:new Set(entry.film ? [entry.film.id] : [])})
    else {
      if (!prior.year && entry.year) prior.year = entry.year
      if (!prior.cover && entry.cover) prior.cover = entry.cover
      prior.posters = [...new Set([...(prior.posters || []), ...(entry.posters || [])])].slice(0, 12)
      if (entry.film) prior.filmIds.add(entry.film.id)
    }
  }
  return index
}

function normalize(items, type, old, index, maxYear) {
  const previous = new Map(old.map(entry => [entry.id, entry]))
  const ids = new Set()
  return items.map((item, position) => {
    if (!object(item) || !validId(item.id) || !text(item.title) || (!own(item, 'rate') && !own(item, 'rating'))) fail()
    const id = String(item.id)
    if (ids.has(id) || (item.type !== undefined && item.type !== (type === 'tv' ? 'tv' : 'movie'))) fail()
    ids.add(id)
    const rank = position + 1
    if ((type === 'top250' || own(item, 'rank')) && item.rank !== rank) fail()
    const same = previous.get(id)
    const shared = index.get(id)
    const rawCover = item.cover_url ?? (object(item.cover) ? item.cover.url : item.cover) ?? item.pic?.large ?? item.pic?.normal
    const cover = rawCover === undefined || rawCover === null || rawCover === '' ? same?.cover || shared?.cover || '' : imageURL(rawCover, true)
    if (!cover || (object(item.rating) && item.rating.max !== undefined && item.rating.max !== 10)) fail()
    if (own(item, 'rating') && item.rating !== null && !object(item.rating)) fail()
    const entry = {
      id, title:text(item.title), year:sourceYear(item, maxYear) || same?.year || shared?.year || '', cover,
      rate:rating(own(item, 'rate') ? item.rate : item.rating?.value), rank,
    }
    const posters = [...new Set([...(same?.posters || []), ...(shared?.posters || [])])].slice(0, 12)
    if (posters.length) entry.posters = posters
    const filmId = same?.film?.id || (shared?.filmIds.size === 1 ? [...shared.filmIds][0] : '')
    if (filmId) entry.film = {id:filmId}
    return entry
  })
}

function documentOK(doc) {
  if (!object(doc) || doc.error || (own(doc, 'code') && doc.code !== 0) || (own(doc, 'error_code') && doc.error_code !== 0)) fail()
}

function searchURL(type) {
  const params = new URLSearchParams({type:type === 'fresh' ? 'movie' : type, tag:type === 'fresh' ? '最新' : '热门', sort:'recommend', page_limit:String(PAGE_SIZE), page_start:'0'})
  return 'https://movie.douban.com/j/search_subjects?' + params
}

const collectionURL = (name, start = 0) => 'https://m.douban.com/rexxar/api/v2/subject_collection/' + name + '/items?start=' + start + '&count=' + PAGE_SIZE

function collectionPage(doc, name, start, total) {
  documentOK(doc)
  if (doc.start !== start || doc.count !== PAGE_SIZE || !Number.isSafeInteger(doc.total) || doc.total < 1 ||
    (total !== undefined && doc.total !== total) || doc.subject_collection?.id !== name || !Array.isArray(doc.subject_collection_items)) fail()
  if (doc.subject_collection_items.length !== Math.min(PAGE_SIZE, doc.total - start)) fail()
  return doc.subject_collection_items
}

async function fetchChart(type, get) {
  if (type !== 'top250' && type !== 'showing') {
    const doc = await get(searchURL(type), REF)
    documentOK(doc)
    const count = PAGE_SIZE
    if (!Array.isArray(doc.subjects) || doc.subjects.length !== count) fail()
    return doc.subjects
  }
  const name = type === 'top250' ? 'movie_top250' : 'movie_showing'
  const first = await get(collectionURL(name), MOBILE_REF)
  const rows = [...collectionPage(first, name, 0, type === 'top250' ? 250 : undefined)]
  const total = first.total
  if (total > (type === 'top250' ? 250 : SHOWING_LIMIT)) fail()
  for (let start = PAGE_SIZE; start < total; start += PAGE_SIZE) {
    const page = await get(collectionURL(name, start), MOBILE_REF)
    rows.push(...collectionPage(page, name, start, total))
  }
  if (rows.length !== total) fail()
  return rows
}

async function fillYears(drafts, index, maxYear, get) {
  const known = new Map([...index].filter(([, entry]) => entry.year).map(([id, entry]) => [id, entry.year]))
  for (const items of drafts.values()) for (const entry of items) if (entry.year) known.set(entry.id, entry.year)
  const missing = new Map()
  for (const [type, items] of drafts) for (const entry of items) if (!entry.year && !known.has(entry.id)) missing.set(entry.id, type === 'tv' ? 'tv' : 'movie')
  let requests = 0
  for (const type of ['movie', 'tv']) {
    if (![...missing].some(([id, kind]) => kind === type && !known.has(id))) continue
    requests++
    try {
      const name = type === 'tv' ? 'tv_hot' : 'movie_hot_gaia'
      const doc = await get(collectionURL(name), MOBILE_REF)
      documentOK(doc)
      if (doc.subject_collection?.id !== name || !Array.isArray(doc.subject_collection_items) || doc.subject_collection_items.length > PAGE_SIZE) continue
      for (const item of doc.subject_collection_items) {
        if (!object(item) || !validId(item.id) || !missing.has(String(item.id))) continue
        try { const value = sourceYear(item, maxYear); if (value && !known.has(String(item.id))) known.set(String(item.id), value) } catch {}
      }
    } catch {}
  }
  for (const [id, type] of missing) {
    if (known.has(id)) continue
    if (requests >= METADATA_BUDGET) break
    requests++
    try {
      const doc = await get('https://m.douban.com/rexxar/api/v2/' + type + '/' + id, 'https://m.douban.com/movie/subject/' + id + '/')
      documentOK(doc)
      if (String(doc.id) !== id || (doc.type !== undefined && doc.type !== type)) continue
      const value = sourceYear(doc, maxYear)
      if (value) known.set(id, value)
    } catch {}
  }
  for (const items of drafts.values()) for (const entry of items) if (!entry.year) entry.year = known.get(entry.id) || ''
}

/** Refresh public chart metadata without modifying the input or inventing film matches. */
export async function refreshCharts(board, {weekly = false, now = Date.now(), get = secureJSON} = {}) {
  if (!object(board) || typeof get !== 'function' || typeof weekly !== 'boolean' || !Number.isSafeInteger(now) || now <= 0 || Number.isNaN(new Date(now).getTime())) throw new TypeError('Invalid refresh options')
  const maxYear = new Date(now).getUTCFullYear() + 5
  const result = previousBoard(board, maxYear)
  const index = catalogIndex(result)
  const drafts = new Map()
  const updated = []
  const failed = []
  for (const type of ['movie', 'tv', 'fresh', 'showing', ...(weekly ? ['top250'] : [])]) {
    try {
      drafts.set(type, normalize(await fetchChart(type, get), type, result[type], index, maxYear))
      updated.push(type)
    } catch { failed.push(type) }
  }
  await fillYears(drafts, index, maxYear, get)
  for (const [type, items] of drafts) result[type] = items
  // `at` is shared by movie and TV: don't claim a failed sibling was refreshed.
  if (drafts.has('movie') && drafts.has('tv')) result.at = now
  for (const [type, field] of [['movie','movieAt'], ['tv','tvAt'], ['fresh', 'freshAt'], ['showing', 'showingAt'], ['top250', 'topAt']]) if (drafts.has(type)) result[field] = now
  return {board:result, updated, failed}
}
