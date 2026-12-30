import test from 'node:test'
import assert from 'node:assert/strict'
import {archivePolicy} from './browser.mjs'
import {fileURLToPath} from 'node:url'
import {readBase,validate} from './state.mjs'
import {publicAlternates,reviewedFile,reviewedFilm,mediaOK,orderLines,summarize} from './rules.mjs'
import {readyRoutes} from './coverage.mjs'
import {checkOpenAlternates,openSelection} from './open-alternates.mjs'

const source=readBase(fileURLToPath(new URL('../..',import.meta.url)))
const now=Date.parse('2026-12-30T12:00:00Z')
const fixture=()=>{
 const films=[],items={}
 for(const [id,pin] of publicAlternates){
  const film=structuredClone(source.catalog.films.find(f=>f.id===id))
  const eps=structuredClone(source.items[id])
  if(film.credit.endsWith(pin.credit))film.credit=film.credit.slice(0,-pin.credit.length)
  eps[0].lines=eps[0].lines.filter(l=>l.url!==pin.url)
  for(const l of eps[0].lines)l.state='ok'
  summarize(film,eps)
  films.push(film);items[id]=eps
 }
 return {catalog:{films},items,misses:{},timings:{}}
}
const run=async tasks=>tasks.map(t=>{
 const p=reviewedFile(t.url),other=publicAlternates.get(p.id)
 return {ok:true,ms:450,width:other.width,height:other.height,adSignals:0,duration:p.seconds,frameChecks:t.samples,overlay:false}
})
test('Open films require exact file and credit identities, primary and alternate playback checks',async()=>{
 const s=fixture(),n=publicAlternates.size
 assert.equal(openSelection(s,now).length,n)
 const r=await checkOpenAlternates(s,now,run,{})
 assert.equal(r.added,n)
 assert.equal(openSelection(s,now).length,0)
 for(const film of s.catalog.films){
  const es=s.items[film.id],ep=es[0]
  assert(reviewedFilm(film,es))
  const [main,backup]=readyRoutes(ep,film)
  const archive=publicAlternates.get(film.id).provider==='archive'
  assert.equal(backup.provider,archive?'archive':'commons')
  assert(archive?['commons','commons-hd'].includes(main.provider):main.provider==='0')
  assert(orderLines([...ep.lines].reverse())[0].provider!==backup.provider)
  if(archive)assert(film.credit.includes('https://archive.org/details/'))
  assert(film.credit.includes('https://commons.wikimedia.org/wiki/File:'))
  assert(!reviewedFilm({...film,credit:'other'},es))
  assert(!mediaOK(backup.url+'?x=1',backup.provider))
  assert(!mediaOK(backup.url.replace(new URL(backup.url).host,'unknown.invalid'),backup.provider))
  assert(!mediaOK(backup.url,'0'))
 }
 validate(source,source)
})
test('Missing video evidence, shortcuts, unreadable frames and overlays do not promote a link',async()=>{
 for(const patch of [{ok:false},{duration:8},{width:480},{overlay:true},{frameChecks:2},{overlay:undefined},{adSignals:1}]){
  const s=fixture()
  const t=await checkOpenAlternates(s,now,async tasks=>(await run(tasks)).map((r,i)=>i%2?{...r,...patch}:r),{})
  assert.equal(t.added,0)
  assert.equal(openSelection(s,now+3600000).length,0)
  assert.equal(openSelection(s,now+86400001).length,publicAlternates.size)
 }
 const s=fixture()
 const result=await checkOpenAlternates(s,now,async tasks=>(await run(tasks)).map((r,i)=>i%2?r:{...r,duration:1}),{})
 assert.equal(result.added,0)
 assert.equal(Object.keys(s.timings).length,0)
})
test('No public credit alteration on deferral and no addition to a renamed or mismatched film',async()=>{
 const s=fixture(),original=structuredClone(s)
 const t=await checkOpenAlternates(s,now,async tasks=>tasks.map(()=>({error:'deferred'})),{})
 assert.equal(t.deferred,publicAlternates.size)
 assert.deepEqual(s,original)
 for(const f of s.catalog.films)f.title+='错版'
 assert(!openSelection(s,now).length)
})

test('Archive delivery is confined to the reviewed edition on its exact nodes',()=>{
 const pins=[...publicAlternates.values()].filter(p=>p.provider==='archive')
 assert.equal(pins.length,2)
 for(const p of pins){
  const guard=archivePolicy(p)
  assert(guard?.allows(p.url))
  const node=p.url.replace('archive.org/download/',p.hosts[0]+'/0/items/')
  assert(guard.allows(node))
  assert(!guard.allows(node+'?x=1'))
  assert(!guard.allows(node.replace('/items/','/other/')))
  assert(!guard.allows(node.replace(p.hosts[0],'dn000000.us.archive.org')))
  assert(!guard.allows(pins.find(v=>v!==p).url))
  assert(!archivePolicy({...p,provider:'commons'}))
  assert(!archivePolicy({...p,url:node}))
  assert(!mediaOK(node,'archive'))
 }
})
