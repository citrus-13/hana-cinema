import { access, readFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { isIP } from 'node:net'
import { delimiter, join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { createInspector, inspectCandidate } from './overlay.mjs'
import { identifyBreaks, measuredIntervals } from './quality.mjs'
import { publicAlternates, reviewedFile } from './rules.mjs'

const require = createRequire(import.meta.url)
const extraPorts = new Map([['play.ly166.com','65'],['kkzycdn.com','65'],['hnts.ymuuy.com','65'],['c.baisiweiting.com','18443']])
const blockedSuffix = /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|test|invalid|example|onion)$/i
const fail = error => ({ ok: false, width: 0, height: 0, adSignals: 0, bitrate: 0, ms: 0, duration: 0, error })
const integer = (value, fallback, low, high) => Number.isFinite(value) ? Math.min(high, Math.max(low, Math.floor(value))) : fallback

function hostname(value) {
  if (typeof value !== 'string' || value.length > 253 || value !== value.trim()) return null
  const host = value.toLowerCase()
  if (isIP(host) || blockedSuffix.test(host) || !host.includes('.') || !/^[a-z0-9.-]+$/.test(host)) return null
  if (host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null
  return host
}

// Exported small helpers allow deterministic security tests without a browser.
export function createRequestPolicy(allowedHosts = []) {
  if (!Array.isArray(allowedHosts) || allowedHosts.length > 256) throw new TypeError('invalidAllowlist')
  const hosts = new Set()
  for (const value of allowedHosts) {
    const host = hostname(value)
    if (!host) throw new TypeError('invalidAllowlist')
    hosts.add(host)
  }
  const allows = value => {
    if (typeof value !== 'string' || value.length > 8192 || !/^https:\/\//.test(value) || /[\s\\\u0000-\u001f\u007f]/.test(value)) return false
    try {
      const url = new URL(value)
      return url.protocol === 'https:' && !url.username && !url.password && !url.hash
        && hosts.has(url.hostname) && hostname(url.hostname) !== null
        && (!url.port || url.port === '443' || extraPorts.get(url.hostname) === url.port)
    } catch { return false }
  }
  return {
    hosts: [...hosts], allows,
    cspSources: [...hosts].flatMap(host => [`https://${host}`, ...(extraPorts.has(host) ? [`https://${host}:${extraPorts.get(host)}`] : [])]).join(' '),
  }
}

// Do not allow arbitrary archive files, redirects or API calls on a CDN.
// Only an exact, pinned open movie and the same file on checked delivery
// nodes can be loaded. This scope is not shared with any HLS provider.
export function archivePolicy(target) {
  if (target?.provider !== 'archive') return null
  const pin = publicAlternates.get(reviewedFile(target.url)?.id)
  if (pin?.provider !== 'archive' || pin.url !== target.url) return null
  const path = new URL(pin.url).pathname.replace('/download/', '/0/items/')
  const policy = createRequestPolicy(['archive.org', ...pin.hosts])
  const exact = new Set([pin.url, ...pin.hosts.map(host => 'https://' + host + path)])
  return { ...policy, allows: url => exact.has(url) && policy.allows(url) }
}

export async function installRequestGuard(session, policy, onBlocked = () => {}) {
  let disposed = false
  const paused = async event => {
    if (disposed) return
    const { requestId, request, resourceType } = event
    const read = ['GET', 'HEAD'].includes(request.method) && ['XHR', 'Fetch', 'Media'].includes(resourceType)
    const corsCheck = request.method === 'OPTIONS' && resourceType === 'Preflight'
    const allowed = policy.allows(request.url) && (read || corsCheck)
    if (!allowed) {
      onBlocked()
      try { await session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }) } catch {}
      return
    }
    // Apply this again to every redirected request. No ambient HTTP credentials.
    const headers = Object.entries(request.headers ?? {})
      .filter(([name]) => !/^(?:authorization|proxy-authorization|cookie|referer)$/i.test(name))
      .map(([name, value]) => ({ name, value: String(value) }))
    try { await session.send('Fetch.continueRequest', { requestId, headers }) }
    catch { if (!disposed) onBlocked() }
  }
  session.on('Fetch.requestPaused', paused)
  try { await session.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] }) }
  catch { session.off('Fetch.requestPaused', paused); throw new Error('guardUnavailable') }
  return async () => {
    disposed = true
    session.off('Fetch.requestPaused', paused)
    try { await session.send('Fetch.disable') } catch {}
  }
}

async function executable(chromePath) {
  const candidates = chromePath ? [chromePath] : (process.env.PATH ?? '').split(delimiter)
    .filter(Boolean).flatMap(dir => ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].map(name => join(dir, name)))
  for (const path of candidates) {
    if (typeof path !== 'string' || !path || /[\u0000\r\n]/.test(path)) continue
    try { await access(path, constants.X_OK); return path } catch {}
  }
  return null
}

// Runs on about:blank. Only the installed, pinned HLS bundle is injected.
async function pageProbe({ url, provider, timeout, samples = 0 }) {
  // Inspect the opening, both corners and late banners of a previously flagged movie.
  const positions = samples === 8 ? [.0005, .12, .1885, .36, .54, .72, .883, .966]
    : samples === 3 ? [.12, .51, .87] : samples === 2 ? [.24, .74] : []
  const bands = []
  const started = performance.now()
  const elapsed = () => Math.round(performance.now() - started)
  const video = document.createElement('video')
  // The explicitly listed open films allow anonymous cross-origin frames.
  if(samples&&url.startsWith('https://upload.wikimedia.org/')&&url.endsWith('.webm'))video.crossOrigin='anonymous'
  video.muted = true
  video.defaultMuted = true
  video.playsInline = true
  video.preload = 'auto'
  const publicFile = provider === 'archive' && samples === 3
  video.width = publicFile ? 1280 : 640
  video.height = publicFile ? 720 : 360
  document.body.append(video)
  let hls, done = false, firstPlaying = 0, adSignals = 0, bitrate = 0, frameHandle
  let frames = 0, frameTime = 0, initialTime, target, previous = 0, seeked = false
  let qualityWork = Promise.resolve(), qualityFailed = false, mediaStage
  const hasFrameCallbacks = typeof video.requestVideoFrameCallback === 'function'
  return new Promise(resolve => {
    const finish = async error => {
      if (done) return
      done = true
      clearTimeout(timer)
      clearInterval(poll)
      const output = { bands, ok: !error, width: video.videoWidth || 0, height: video.videoHeight || 0,
        adSignals: 0, bitrate, ms: firstPlaying || elapsed(), duration: Number.isFinite(video.duration) ? video.duration : 0 }
      if (frameHandle !== undefined) video.cancelVideoFrameCallback(frameHandle)
      video.onerror = null
      video.onplaying = null
      video.onseeked = null
      hls?.destroy()
      video.pause()
      video.removeAttribute('src')
      video.load()
      video.remove()
      await qualityWork
      output.adSignals = adSignals
      if (qualityFailed) error ||= 'qualityCheckFailed'
      if (error) { output.ok = false; output.error = error }
      if (error === 'hlsError' && mediaStage) output.mediaStage = mediaStage
      resolve(output)
    }
    const timer = setTimeout(() => void finish('timeout'), timeout)
    const decodedFrames = () => {
      if (hasFrameCallbacks) return frames
      const q = video.getVideoPlaybackQuality?.()
      return q ? Math.max(0, q.totalVideoFrames - q.droppedVideoFrames) : 0
    }
    let reading = false
    const poll = setInterval(async () => {
      if (reading || done || video.paused || video.seeking || !video.videoWidth || !video.videoHeight) return
      initialTime ??= video.currentTime
      const count = decodedFrames()
      if (target === undefined && count > 1 && video.currentTime > initialTime + 0.6) {
        if (!Number.isFinite(video.duration) || video.duration < 3) { void finish('seekUnavailable'); return }
        target = positions.length ? video.duration * positions[0] : Math.min(video.duration * 0.35, 62)
        if (Math.abs(target - video.currentTime) < 1) target = Math.min(video.currentTime + 2, video.duration - 0.8)
        if (Math.abs(target - video.currentTime) < 0.7) { void finish('seekUnavailable'); return }
        previous = count
        seeked = false
        try { video.currentTime = target } catch { void finish('seekFailed') }
      } else if (target !== undefined && seeked && video.currentTime > target + 0.55
        && count > previous + 1 && (!hasFrameCallbacks || frameTime > target + 0.3)) {
        if (positions.length) {
          try {
            if (publicFile) {
              // Check the actual visible player in the isolated QA page.
              // Only the runner sees these pixels. Do not retain images.
              reading = true
              await window.ranaCheckPicture()
              reading = false
              if (done) return
              bands.push(null)
            } else {
              const canvas = document.createElement('canvas')
              const h = Math.floor(video.videoHeight * .23)
              canvas.width = Math.min(video.videoWidth, 1600)
              const band = Math.min(400, Math.round(h * canvas.width / video.videoWidth))
              if (!band) throw Error('Empty picture')
              canvas.height = samples === 8 ? band * 2 : band
              const ctx = canvas.getContext('2d')
              ctx.drawImage(video, 0, 0, video.videoWidth, h, 0, 0, canvas.width, band)
              if (samples === 8) ctx.drawImage(video, 0, video.videoHeight - h, video.videoWidth, h, 0, band, canvas.width, band)
              bands.push(canvas.toDataURL('image/jpeg', .9).split(',')[1])
            }
            if (bands.length < positions.length) {
              previous = count
              seeked = false
              target = video.duration * positions[bands.length]
              video.currentTime = target
              return
            }
          } catch { void finish('screenUnavailable'); return }
        }
        void finish()
      }
    }, 150)
    video.onplaying = () => { firstPlaying ||= elapsed() }
    video.onseeked = () => { seeked = true }
    video.onerror = () => void finish(({ 1: 'playbackAborted', 2: 'mediaNetwork', 3: 'mediaDecode', 4: 'unsupportedMedia' })[video.error?.code] ?? 'mediaError')
    if (hasFrameCallbacks) {
      const frame = (_, metadata) => {
        if (done) return
        frames++
        frameTime = metadata.mediaTime
        frameHandle = video.requestVideoFrameCallback(frame)
      }
      frameHandle = video.requestVideoFrameCallback(frame)
    }
    if (positions.length) video.defaultPlaybackRate = video.playbackRate = 2
    const play = () => void video.play().catch(error => void finish(['NotAllowedError', 'SecurityError'].includes(error?.name) ? 'playbackBlocked' : 'playbackFailed'))
    try {
      if (/\.m3u8(?:[?#]|$)/i.test(url)) {
        const Engine = window.Hls
        if (!Engine?.isSupported()) { void finish('unsupportedMedia'); return }
        hls = new Engine({ autoStartLoad: false, maxBufferLength: 4, maxMaxBufferLength: 6, maxBufferSize: 8000000,
          capLevelToPlayerSize: false, enableWorker: false, lowLatencyMode: false, backBufferLength: 0,
          manifestLoadingMaxRetry: 0, levelLoadingMaxRetry: 0, fragLoadingMaxRetry: 0 })
        hls.on(Engine.Events.ERROR, (_, data) => {
          const status=Number(data.response?.code)
          if (status===429) { void finish('rateLimited'); return }
          if (status===401 || status===403 || status===418 || status===451) { void finish('accessDenied'); return }
          if (data.fatal || ['manifestLoadError', 'levelLoadError', 'fragLoadError'].includes(data.details)) {
            const stage = /^manifest/i.test(data.details) ? 'manifest' : /^level/i.test(data.details) ? 'level' :
              /^frag/i.test(data.details) ? 'segment' : 'stream'
            const reason = status === 410 || status === 404 ? 'missing' : status >= 500 && status < 600 ? 'server' :
              /parsing|codec|incompatible/i.test(data.details) ? 'format' :
              stage === 'manifest' && status > 0 ? 'response' : 'transport'
            mediaStage = stage + '-' + reason
            void finish('hlsError')
          }
        })
        hls.on(Engine.Events.LEVEL_LOADED, (_, data) => {
          if (done) return
          const text = data.details.m3u8 || ''
          const explicit = (text.match(/^#[^\r\n]*(?:\bCUE-OUT\b|\bSCTE35(?:-OUT|-IN|-CMD)?\b)[^\r\n]*/gim) ?? []).length
          // A separate short opener on these playlists is a warning, not
          // enough evidence to remove or skip any part of the actual film.
          const fragments19 = data.details.fragments || []
          const opener = String(provider)==='19' && fragments19.length>1 &&
            fragments19[0].cc!==fragments19[1].cc && Math.abs(fragments19[0].duration-5.25)<.025 &&
            String(fragments19[0].url).startsWith('https://ts1.yhzybf.com/')
          adSignals = Math.max(adSignals, explicit, Number(opener))
          const fragments = data.details.fragments.map(({ cc, start, duration }) => ({ cc, start, duration }))
          qualityWork = qualityWork.then(async () => {
            try { adSignals = Math.max(adSignals, await window.ranaBreakCount(provider, fragments)) }
            catch { qualityFailed = true }
          })
        })
        hls.on(Engine.Events.MANIFEST_PARSED, () => {
          if (done) return
          const levels = hls.levels.map((level, index) => ({ level, index }))
            .filter(({ level }) => level.supportedResult?.supported !== false
              && (!level.videoCodec || MediaSource.isTypeSupported(`video/mp4; codecs="${level.videoCodec}"`))
              && (!level.audioCodec || MediaSource.isTypeSupported(`audio/mp4; codecs="${level.audioCodec}"`)))
            .sort((a, b) => b.level.width * b.level.height - a.level.width * a.level.height || b.level.bitrate - a.level.bitrate)
          if (!levels.length) { void finish('unsupportedMedia'); return }
          bitrate = Number.isFinite(levels[0].level.bitrate) ? levels[0].level.bitrate : 0
          hls.startLevel = levels[0].index
          hls.currentLevel = levels[0].index
          hls.startLoad(0)
          play()
        })
        hls.loadSource(url)
        hls.attachMedia(video)
      } else {
        video.src = url
        play()
      }
    } catch { void finish('probeError') }
  })
}

async function probeOne(browser, target, policy, bundle, timeout) {
  let context, disposeGuard, deadline, blocked = false
  try {
    const archive = target.provider === 'archive' && target.samples === 3
    const pictures = []
    context = await browser.newContext({ acceptDownloads: false, ignoreHTTPSErrors: false,
      serviceWorkers: 'block', permissions: [], viewport: archive ? { width: 1296, height: 736 } : { width: 640, height: 360 } })
    context.setDefaultTimeout(5000)
    const page = await context.newPage()
    context.on('page', popup => { if (popup !== page) void popup.close().catch(() => {}) })
    const session = await context.newCDPSession(page)
    disposeGuard = await installRequestGuard(session, policy, () => { blocked = true })
    await session.send('Network.enable')
    await session.send('Network.setCacheDisabled', { cacheDisabled: true })
    let observed, levelReports = 0
    await page.exposeFunction('ranaBreakCount', (provider, fragments) => {
      if (provider !== target.provider || !Array.isArray(fragments) || fragments.length > 20000
        || fragments.some(f => !f || ![f.cc, f.start, f.duration].every(Number.isFinite) || f.start < 0 || f.duration <= 0)) throw new Error('invalidQualityInput')
      const spans = identifyBreaks(provider, fragments)
      // A level switch might present two different timelines. Use only a
      // single, continuous measurement, and never persist the fragments.
      if (String(provider) === '8') observed = ++levelReports === 1 ? measuredIntervals(provider, fragments, spans) : undefined
      return spans.length
    })
    if (archive) {
      await page.exposeFunction('ranaCheckPicture', async () => {
        if (pictures.length >= 3) throw Error('Unexpected image')
        const clip = await page.locator('video').evaluate(v => {
          const box = v.getBoundingClientRect()
          const scale = Math.min(box.width / v.videoWidth, box.height / v.videoHeight)
          const w = v.videoWidth * scale, h = v.videoHeight * scale
          return { x: Math.ceil(box.x + (box.width - w) / 2), y: Math.ceil(box.y + (box.height - h) / 2),
            width: Math.floor(w), height: Math.floor(.23 * h) }
        })
        if (!(clip.width >= 640 && clip.height >= 72 && clip.x >= 0 && clip.y >= 0 &&
          clip.x + clip.width <= 1296 && clip.y + clip.height <= 736)) throw Error('Missing picture')
        const image = await page.screenshot({ type: 'jpeg', quality: 90, clip, timeout: 3500 })
        pictures.push(image.toString('base64'))
      })
    }
    const nonce = randomBytes(18).toString('base64')
    const csp = `default-src 'none'; script-src 'nonce-${nonce}'; connect-src ${policy.cspSources}; media-src blob: ${policy.cspSources}; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`
    await page.setContent(`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>Playback verification</title><body></body>`, { waitUntil: 'domcontentloaded', timeout: 5000 })
    await page.evaluate(({ source, nonce }) => {
      const script = document.createElement('script')
      script.nonce = nonce
      script.textContent = source
      document.head.append(script)
    }, { source: bundle, nonce })
    const result = await Promise.race([
      page.evaluate(pageProbe, { ...target, timeout }),
      new Promise(resolve => { deadline = setTimeout(() => resolve(fail('timeout')), timeout + 2500) }),
    ])
    if (blocked) return fail('blockedRequest')
    if (archive && result?.ok) result.bands = pictures
    if (!result || ![result.width, result.height, result.adSignals, result.bitrate, result.ms, result.duration].every(Number.isFinite)
      || result.ok && (!result.width || !result.height || result.duration <= 0)) return fail('invalidProbeResult')
    if (observed && result.adSignals === observed.count) {
      if (result.ok && Math.abs(result.duration - observed.duration) <= 1) result.measuredIntervals = observed
      // Only a comparison of two new routes may use this duration. The
      // interrupted stream is still a failure and earns no playback credit.
      else if (result.ok === false && result.error === 'hlsError' &&
        ['segment-server', 'segment-transport'].includes(result.mediaStage))
        result.interruptedTimeline = observed
    }
    return result
  } catch { return fail(blocked ? 'blockedRequest' : 'browserProbeFailed') }
  finally {
    clearTimeout(deadline)
    if (context) await context.close().catch(() => {})
    if (disposeGuard) await disposeGuard()
  }
}

const manifestDisconnected = r => r?.ok === false && r.error === 'hlsError' && r.mediaStage === 'manifest-transport'

// A shared outage is inconclusive for both existing and proposed routes.
// Keep confirmed results (including HTTP errors) and the original order.
export function deferTransportFailures(queue,results,transportPaused,activity){
  if(!transportPaused.size)return
  for(const {target,index} of queue){
    if(manifestDisconnected(results[index])&&transportPaused.has(new URL(target.url).hostname)){
      results[index]=fail('deferred')
      activity.transportFailures=(activity.transportFailures||0)+1
    }
  }
}

// Keep independent origins moving even when a season is served by one host.
// The limit is per playback, not per HLS fragment. Keep indices aligned with
// callers; mutable counters never contain addresses or browser data.
export async function playQueue(queue,parallel,check,activity={},pause=new Set(),transportPaused=new Set()){
  const lanes=integer(parallel,3,1,5)
  const hosts=new Map(),sources=new Map(),streaks=new Map()
  const pending=queue.map(entry=>({...entry,host:new URL(entry.target.url).hostname,source:String(entry.target.provider)}))
  let active=0
  const count=(table,key,n)=>table.set(key,(table.get(key)||0)+n)
  async function lane(){
    while(pending.length){
      const i=pending.findIndex(t=>(hosts.get(t.host)||0)<2&&(sources.get(t.source)||0)<2)
      if(i<0)return
      const {target,index,host,source}=pending.splice(i,1)[0]
      if(pause.has(host)||transportPaused.has(host)){
        const key=pause.has(host)?'throttled':'transportDeferred'
        await check(target,index,true)
        activity[key]=(activity[key]||0)+1
        continue
      }
      active++
      count(hosts,host,1);count(sources,source,1)
      activity.peak=Math.max(activity.peak||0,active)
      activity.perHostPeak=Math.max(activity.perHostPeak||0,hosts.get(host))
      activity.perProviderPeak=Math.max(activity.perProviderPeak||0,sources.get(source))
      try{
        const result=await check(target,index,false)
        if(result?.error==='accessDenied'||result?.error==='rateLimited')pause.add(host)
        if(!result||result.error==='deferred'||transportPaused.has(host))continue
        if(!manifestDisconnected(result)){
          streaks.delete(host)
          continue
        }
        // Query tokens can differ on repeated visits to one playlist.
        const paths=streaks.get(host)||new Set()
        paths.add(new URL(target.url).pathname)
        streaks.set(host,paths)
        if(paths.size>=6){
          transportPaused.add(host)
          activity.transportOrigins=(activity.transportOrigins||0)+1
        }
      }finally{
        count(hosts,host,-1);count(sources,source,-1);active--
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(queue.length,lanes)},lane))
}

export async function probeBatch(targets, { parallel = 3, activity = {}, pausedHosts = new Set(), transportPaused = new Set(), segmentHosts = {}, timeout = 14000, deadline = Infinity, chromePath = process.env.CHROME_BIN, allowedHosts = [] } = {}) {
  if (!Array.isArray(targets)) return []
  if (!targets.length) return []
  let policy
  try { policy = createRequestPolicy(allowedHosts) }
  catch { return targets.map(() => fail('invalidAllowlist')) }
  const results = targets.map(() => fail('invalidTarget'))
  const queue = targets.map((target, index) => ({ target, index })).filter(({ target }) => target
    && (target.provider === 'archive' ? !!archivePolicy(target) : policy.allows(target.url))
    && ['string', 'number'].includes(typeof target.provider) && String(target.provider).length <= 80)
  if (!queue.length) return results
  const chrome = await executable(chromePath)
  if (!chrome) { for (const { index } of queue) results[index] = fail('chromeUnavailable'); return results }
  // Only for the matching provider and only after the playlist itself has
  // passed the regular origin policy. Never authorize a CDN as a directory.
  const scopes=new Map()
  try {
    for(const [id,hosts] of Object.entries(segmentHosts)){
      if(!Array.isArray(hosts))throw Error('bad segment hosts')
      scopes.set(id,createRequestPolicy([...allowedHosts,...hosts]))
    }
  } catch { return targets.map(() => fail('invalidAllowlist')) }
  let browser, reader
  try {
    const [{ chromium }, bundle] = await Promise.all([import('playwright-core'), readFile(require.resolve('hls.js/dist/hls.min.js'), 'utf8')])
    browser = await chromium.launch({ executablePath: chrome, headless: true, chromiumSandbox: true, timeout: 15000,
      env: { PATH: process.env.PATH ?? '', HOME: tmpdir(), TMPDIR: tmpdir(), LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', TZ: 'UTC' },
      args: ['--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--disable-sync',
        '--disable-breakpad', '--disable-crash-reporter', '--no-proxy-server'] })
    reader = createInspector()
    await playQueue(queue,parallel,async (target,index,paused)=>{
      const samples=[2,3,8].includes(target.samples)?target.samples:0
      const base=integer(timeout,14000,1000,30000)
      const allowance=samples===8?Math.max(base,96000):samples?Math.max(base,28000):base
      if(paused||Date.now()+allowance+5000>deadline){
        results[index]=fail('deferred')
        return
      }
      const result=await probeOne(browser,{url:target.url,provider:target.provider,samples},archivePolicy(target)||scopes.get(String(target.provider))||policy,bundle,allowance)
      results[index]=await inspectCandidate(result,samples,reader)
      return results[index]
    },activity,pausedHosts,transportPaused)
  } catch {
    for (const { index } of queue) if (results[index].error === 'invalidTarget') results[index] = fail('browserUnavailable')
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (reader) await reader.close()
  }
  deferTransportFailures(queue,results,transportPaused,activity)
  return results
}
