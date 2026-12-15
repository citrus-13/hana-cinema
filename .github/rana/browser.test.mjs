import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequestPolicy, installRequestGuard, probeBatch } from './browser.mjs'

test('only exact allowlisted HTTPS hostnames and approved ports pass', () => {
  const policy = createRequestPolicy(['media.public-cdn.com', 'play.ly166.com', 'kkzycdn.com'])
  for (const url of ['https://media.public-cdn.com/movie.m3u8', 'https://media.public-cdn.com:443/a.ts?token=public',
    'https://play.ly166.com:65/a.ts', 'https://kkzycdn.com:65/a.ts']) assert.equal(policy.allows(url), true, url)
  for (const url of ['http://media.public-cdn.com/a.ts', 'https://media.public-cdn.com:65/a.ts',
    'https://media.public-cdn.com:8443/a.ts', 'https://play.ly166.com:66/a.ts', 'https://unknown.public-cdn.com/a.ts',
    'https://sub.media.public-cdn.com/a.ts', 'https://media.public-cdn.com.evil.com/a.ts', 'https://media.public-cdn.com./a.ts',
    'https://user:password@media.public-cdn.com/a.ts', 'https://media.public-cdn.com/a.ts#fragment',
    'https://media.public-cdn.com\\@other.com/a.ts', '\nhttps://media.public-cdn.com/a.ts',
    'file:///etc/hosts', 'data:text/plain,hello', 'blob:https://media.public-cdn.com/id',
    'https://127.0.0.1/a.ts', 'https://2130706433/a.ts', 'https://[::1]/a.ts']) assert.equal(policy.allows(url), false, url)
  assert.equal(createRequestPolicy([]).allows('https://media.public-cdn.com/a.ts'), false)
  assert.equal(createRequestPolicy(['media.public-cdn.com']).allows('https://kkzycdn.com:65/a.ts'), false)
})

test('malformed, local, wildcard and IP allowlists fail closed', () => {
  for (const hosts of [null, 'media.public-cdn.com', ['*'], ['*.public-cdn.com'], ['localhost'], ['a.local'], ['a.internal'],
    ['10.0.0.1'], ['[::1]'], ['https://media.public-cdn.com'], ['media.public-cdn.com:443'], ['media.public-cdn.com.'],
    ['media..public-cdn.com'], [' media.public-cdn.com'], ['a_bad.public-cdn.com']]) assert.throws(() => createRequestPolicy(hosts), /invalidAllowlist/)
  assert.deepEqual(createRequestPolicy(['MEDIA.PUBLIC-CDN.COM', 'media.public-cdn.com']).hosts, ['media.public-cdn.com'])
})

class Session extends EventEmitter {
  calls = []
  async send(method, params) { this.calls.push({ method, params }) }
  request(requestId, url, resourceType = 'XHR', method = 'GET', headers = {}) {
    this.emit('Fetch.requestPaused', { requestId, resourceType, request: { url, method, headers } })
  }
}
const flush = () => new Promise(resolve => setImmediate(resolve))

test('guard rechecks redirect hops, segments and credentials without relaxing CORS', async () => {
  const session = new Session()
  let blocked = 0
  const dispose = await installRequestGuard(session, createRequestPolicy(['media.public-cdn.com']), () => blocked++)
  assert.deepEqual(session.calls[0], { method: 'Fetch.enable', params: { patterns: [{ urlPattern: '*', requestStage: 'Request' }] } })
  session.request('manifest', 'https://media.public-cdn.com/a.m3u8', 'XHR', 'GET', { Origin: 'null', Authorization: 'secret', Cookie: 'secret', 'Proxy-Authorization': 'secret', Referer: 'secret', Range: 'bytes=0-100' })
  session.request('redirect', 'https://outside.public-cdn.com/segment.ts')
  session.request('downgrade', 'http://media.public-cdn.com/segment.ts')
  session.request('segment', 'https://media.public-cdn.com/segment.ts', 'Media')
  session.request('key', 'https://media.public-cdn.com/key', 'XHR')
  session.request('cors', 'https://media.public-cdn.com/segment.ts', 'Preflight', 'OPTIONS', { Origin: 'null', 'Access-Control-Request-Method': 'GET' })
  session.request('document', 'https://media.public-cdn.com/page', 'Document')
  session.request('script', 'https://media.public-cdn.com/script.js', 'Script')
  session.request('post', 'https://media.public-cdn.com/license', 'XHR', 'POST')
  await flush()
  assert.equal(blocked, 5)
  assert.deepEqual(session.calls.find(c => c.params?.requestId === 'manifest'), {
    method: 'Fetch.continueRequest', params: { requestId: 'manifest', headers: [{ name: 'Origin', value: 'null' }, { name: 'Range', value: 'bytes=0-100' }] },
  })
  for (const requestId of ['redirect', 'downgrade', 'document', 'script', 'post'])
    assert.deepEqual(session.calls.find(c => c.params?.requestId === requestId), { method: 'Fetch.failRequest', params: { requestId, errorReason: 'BlockedByClient' } })
  for (const requestId of ['segment', 'key', 'cors']) assert.equal(session.calls.find(c => c.params?.requestId === requestId).method, 'Fetch.continueRequest')
  await dispose()
  assert.equal(session.listenerCount('Fetch.requestPaused'), 0)
})

test('batch rejects unsafe targets in original order without loading Chrome or networking', async () => {
  const targets = [{ url: 'http://media.public-cdn.com/a.m3u8', provider: '8' },
    { url: 'https://outside.public-cdn.com/a.m3u8', provider: '8' }, null,
    { url: 'https://media.public-cdn.com/a.m3u8', provider: {} }]
  const results = await probeBatch(targets, { allowedHosts: ['media.public-cdn.com'] })
  assert.equal(results.length, targets.length)
  for (const result of results) assert.deepEqual(result, { ok: false, width: 0, height: 0, adSignals: 0, bitrate: 0, ms: 0, duration: 0, error: 'invalidTarget' })
  assert.deepEqual(await probeBatch([]), [])
  assert.deepEqual(await probeBatch(null), [])
  assert.equal((await probeBatch([{ url: 'https://media.public-cdn.com/a.m3u8', provider: 8 }], { allowedHosts: ['127.0.0.1'] }))[0].error, 'invalidAllowlist')
})
